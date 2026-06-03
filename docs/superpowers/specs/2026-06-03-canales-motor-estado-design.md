# Spec — Sub-proyecto 2: Capa de Canales + Motor de Estado Conversacional

**Plataforma de Automatización Omnicanal Legal — Prats & Simon Abogados**
Fecha: 2026-06-03 · Versión: 1.0 · Estado: aprobado para planificación

---

## 1. Contexto

Segundo sub-proyecto de la plataforma omnicanal legal. El sub-proyecto 1 (Cimientos + Panel) ya entregó: monorepo pnpm (`shared`/`backend`/`panel`), modelo de datos completo (con enums `conv_state`, `follow_up`, `viabilidad`, `materia`, `channel`), auth, y el panel operativo (Inbox/Recepción/Equipo) alimentado por una DB sembrada.

Este sub-proyecto construye **el motor que recibe y responde mensajes reales**: la capa de canales (capa 2 del diagrama de flujo) y el motor de estado conversacional (capa 3). Conecta el panel — hoy con datos mock — a mensajes de verdad.

### Orden de construcción de la plataforma
1. Cimientos + Panel ✅ (implementado y mergeado)
2. **Capa de canales + Motor de estado** (este spec)
3. Motor de IA
4. Agendamiento + Leads 72hs
5. Legal Surf

### Decisiones de scope ya tomadas
- **Credenciales Meta/TikTok**: NO disponibles aún (verificación corre por cuenta del cliente, tiempos dependen de cada plataforma). Se construye toda la capa de canales contra la spec de cada API + un inyector de webhooks simulados para testear e2e; la conexión real se enchufa cuando lleguen las credenciales.
- **Auto-respuesta**: el motor incluye que el bot responda solo, vía una interfaz `Policy` (el "cerebro") con una implementación **stub determinista por reglas**. La IA reemplaza la política en el sub-proyecto 3 sin tocar el motor.
- **Transiciones por tiempo**: incluidas en este sub-proyecto (scheduler con jobs Redis): 72hs sin respuesta → `estancada`. La pieza es reusable para los recordatorios del sub-proyecto 4.
- **Arquitectura async**: BullMQ (colas sobre Redis). Una pieza cubre debounce, reintentos de envío y jobs demorados.
- **Salida del bot**: solo texto en v1 (sin media saliente).
- **Al llegar a `agendando`**: el bot hace **handoff a un humano** del panel (el agendamiento automático es el sub-proyecto 4).

---

## 2. Objetivo

- Recibir webhooks de los 4 canales (WhatsApp, Instagram, Messenger, TikTok), normalizarlos y unificarlos.
- Deduplicar y agrupar ráfagas (buffer/debounce) antes de procesar.
- Motor de estado por contacto+materia que avanza la conversación y decide acciones vía una política enchufable.
- Capa de envío unificada con reintentos; en sim mode no pega a providers reales.
- Scheduler de transiciones temporizadas (72hs → estancada).
- Inyector de webhooks simulados que ejerce el pipeline real, para testeo e2e y demo.

**No incluye**: motor de IA (sub-proyecto 3 — reemplaza la política stub), agendamiento automático / Google Calendar (sub-proyecto 4), Legal Surf (sub-proyecto 5), media saliente, conexión real a providers (se enchufa con credenciales).

---

## 3. Arquitectura y estructura de módulos

Todo se suma al `packages/backend` existente. Nueva dependencia `bullmq` + un proceso **worker** separado del API.

```
packages/backend/src/
├─ core/
│  └─ queue.ts            # conexión BullMQ + definición de las 3 colas (ingest, outbound, scheduler)
├─ channels/             # CAPA DE CANALES (contra spec de cada API)
│  ├─ types.ts           # NormalizedInbound, OutboundMessage, SendResult, ChannelAdapter
│  ├─ registry.ts        # getAdapter(channel) → ChannelAdapter
│  ├─ whatsapp.ts        # parse webhook Meta Cloud + send + verify + firma HMAC
│  ├─ messenger.ts       # parse + send (Meta)
│  ├─ instagram.ts       # parse + send (Meta)
│  ├─ tiktok.ts          # parse + send (spec)
│  ├─ sim-transport.ts   # transporte simulado de salida (sin creds)
│  └─ __fixtures__/      # payloads de ejemplo por canal (compartidos con tests + inyector)
├─ modules/
│  └─ webhooks/
│     └─ routes.ts       # GET /webhooks/:channel (verify), POST /webhooks/:channel (ingesta)
├─ engine/               # MOTOR DE ESTADO
│  ├─ machine.ts         # transiciones puras (state, event) → nextState | error
│  ├─ policy.ts          # interfaz Policy + tipos PolicyContext/PolicyDecision/Action
│  ├─ stub-policy.ts     # política determinista por reglas (reemplazable por IA)
│  ├─ processor.ts       # step(convId): carga ctx → policy → aplica acciones → persiste/encola
│  └─ scheduler.ts       # scheduleStale/cancelStale (jobs demorados)
├─ workers/
│  └─ worker.ts          # proceso worker: consume ingest/outbound/scheduler
├─ db/
│  └─ schema.ts          # +columna conversations.last_bot_step_at
└─ scripts/
   └─ sim-inbound.ts     # CLI: inyecta webhooks simulados al endpoint real (sucesor de mock:stream)
```

**Procesos** (`pnpm dev` levanta los 3): **api** (Fastify, recibe webhooks y los encola), **worker** (consume colas), **panel** (Vite).

**Principios de borde:**
- `channels/` solo traduce (payload provider ↔ formato normalizado); no conoce el motor.
- `engine/` no conoce HTTP ni providers; recibe eventos normalizados, decide acciones, persiste/encola.
- `policy.ts` aísla el "qué responder" → la IA del sub-proyecto 3 implementa `Policy.decide` sin tocar `processor`/`machine`.
- Webhook entrante = **encolar y devolver 200 al toque**; el procesamiento es async en el worker.

---

## 4. Capa de canales (adaptadores)

### Tipos normalizados (`channels/types.ts`)
```ts
interface NormalizedInbound {
  channel: Channel;
  externalUserId: string;        // → channel_identities.external_id
  handle: string | null;
  providerMessageId: string;     // → dedup + messages.external_id
  timestamp: number;             // epoch ms
  type: MsgType;                 // text | audio | image | file
  text: string | null;
  mediaUrl: string | null;       // descarga diferida a IA
}
interface OutboundMessage { channel: Channel; externalUserId: string; text: string; }
interface SendResult { providerMessageId: string | null; ok: boolean; error?: string; }
interface ChannelAdapter {
  channel: Channel;
  verify(query: Record<string,string>): { ok: boolean; challenge?: string };
  parseWebhook(req: { body: unknown; headers: Record<string,string|undefined> }): NormalizedInbound[];
  send(msg: OutboundMessage): Promise<SendResult>;
}
```

### Por canal (cada uno aislado, testeable con fixtures)
- **whatsapp**: Meta Cloud API. Webhook `entry[].changes[].value.messages[]`. Firma `X-Hub-Signature-256` (HMAC-SHA256 con app secret). Send `POST /{phone_id}/messages`. Verify `hub.mode/hub.verify_token/hub.challenge`.
- **messenger / instagram**: Meta Graph, estructura `entry[].messaging[]`. Misma firma Meta. Ruteo consciente de canal (resuelve la mudez actual de esos canales).
- **tiktok**: handshake + payload propios (contra spec).

### Resolución de identidad omnicanal
`parseWebhook` da `(channel, externalUserId)`. El processor busca `channel_identities` por `UNIQUE(channel, external_id)`; si no existe, crea `contact` + `channel_identity` + `conversation` (status=`bot`, state=`nuevo`).

### Verificación de firma
Flag `CHANNELS_VERIFY_SIGNATURE` (env). En prod prendida (valida HMAC). En dev/sim apagada (los payloads simulados no firman).

### Registry y sim mode
`getAdapter(channel)` devuelve el adapter. Con `CHANNELS_SIM=true`, `send()` delega al `sim-transport` (no pega a providers).

---

## 5. Pipeline de ingesta

```
POST /webhooks/:channel
  1. (prod) verificar firma → si falla, 401
  2. adapter.parseWebhook → NormalizedInbound[]
  3. por cada inbound:
       a. DEDUP rápido: Redis SETNX dedup:{channel}:{providerMessageId} TTL 24h → si existía, descartar
       b. resolver identidad (crear contact+identity+conversation si no existe)
       c. persistir message (direction=inbound, type, body, media_url, external_id=providerMessageId)
       d. update conversation.lastMessageAt ; publish bus message:new (panel lo ve YA)
       e. cancelStale(convId)   (el usuario respondió)
       f. si conversation.status == 'bot' → programar/refrescar FLUSH debounce
  4. return 200
```

**Debounce** (`INGEST_DEBOUNCE_MS=6000`, env): job demorado `flush:{convId}`; cada inbound dentro de la ventana resetea el timer (remove + re-add). Al disparar, el worker corre `processor.step(convId)`.

**Dedup**: nivel rápido Redis `SETNX` por `providerMessageId`; nivel persistente `messages.external_id`.

**Gating del bot**: el flush solo se programa si `status=='bot'`. Cuando un agente toma la conversación (`abierta_humano`), el bot no auto-responde; al soltarla vuelve. El inbound siempre se persiste y se ve en el panel.

**Endpoint**: `POST /webhooks/:channel` público (lo llaman providers / inyector). `:channel` validado contra los 4 canales.

---

## 6. Motor de estado

### `machine.ts` — transiciones puras
Función `transition(state, event) → nextState | error`. Tabla:
```
nuevo        recibe_consulta     → calificando
calificando  materia_detectada   → viable | no_viable
calificando  postergado          → seguimiento
viable       quiere_agendar      → agendando
seguimiento  reactiva            → calificando
*            72hs_sin_respuesta  → estancada
```
Rechaza transiciones inválidas (loguea, no rompe). No decide contenido.

### `policy.ts` — interfaz del cerebro (la IA la reemplaza)
```ts
interface PolicyContext { conversation: Conversation; newMessages: Message[]; }
type Action =
  | { kind: 'reply'; text: string }
  | { kind: 'setState'; state: ConvState }
  | { kind: 'setMateria'; materia: Materia }
  | { kind: 'setViabilidad'; viabilidad: Viabilidad }
  | { kind: 'setFollowUp'; followUp: FollowUp }
  | { kind: 'handoff'; reason: string }
  | { kind: 'close' };
interface PolicyDecision { actions: Action[]; }
interface Policy { decide(ctx: PolicyContext): Promise<PolicyDecision>; }
```

### `stub-policy.ts` — determinista por reglas
- **nuevo** → reply saludo + `setState(calificando)`.
- **calificando** → match materia por keyword → `setMateria` + `setViabilidad('media')` + `setState(viable)` + reply ofreciendo cita. Sin materia → reply pidiendo más detalle (no avanza).
- keyword rechazo/hostil/resuelto → `setFollowUp(...)` + reply + `close`.
- **viable** + "sí/dale/quiero" → `setState(agendando)` + `handoff('cliente listo para agendar')`.

El stub es deliberadamente simple (keywords). La IA implementa `decide` con NLU real; `processor`/`machine` no cambian.

### `processor.ts` — un paso (en el worker)
```
step(convId):
  1. cargar conversation + newMessages (desde conversation.lastBotStepAt)
  2. si status != 'bot' → return (gated)
  3. decision = policy.decide(ctx)
  4. aplicar acciones en orden:
       reply    → persistir message outbound_bot (status='sent') + encolar outbound + scheduleStale(convId)
       setState → validar con machine.transition, update conversation.state
       setMateria/Viabilidad/FollowUp → update conversation
       handoff  → status='abierta_humano', publish bus
       close    → status='cerrada', closedAt=now
  5. conversation.lastBotStepAt = now
```

**Cambio de schema**: +columna `conversations.last_bot_step_at` (timestamp, nullable). Migración chica.

---

## 7. Capa de envío (outbound)

Toda salida pasa por la cola `outbound` + el adapter. Dos orígenes: respuesta del bot (`processor`) y respuesta del agente (`POST /conversations/:id/messages`).

**Worker `outbound`** (job `{messageId, channel, externalUserId, text}`):
```
1. idempotencia: si message.status ∈ {delivered, read} → skip
2. res = getAdapter(channel).send({channel, externalUserId, text})
3. ok → message.status='delivered', external_id=res.providerMessageId, publish bus
   error → throw → BullMQ reintenta (3 intentos, backoff exponencial)
4. tras agotar → message.status='failed' + publish bus (panel lo marca en rojo)
```

El mensaje se persiste con `status='sent'` antes de encolar (el panel lo ve al instante); el worker lo lleva a `delivered`/`failed`.

**Sim transport** (`CHANNELS_SIM=true`): `send()` marca `delivered` y publica al bus, sin pegar a providers. Permite ver el loop completo en el panel sin credenciales.

**Integración sub-proyecto 1**: `POST /conversations/:id/messages` ahora **encola outbound best-effort** (try/catch, nunca rompe el request) para que la respuesta del agente llegue al usuario por su canal.

**Marca de leído (entrante)**: `adapter.markRead(providerMessageId)` opcional, best-effort, no-op en sim. Orden estricto por conversación = mejora futura (no v1).

---

## 8. Scheduler

Helper `scheduler.ts`: `scheduleStale(convId)` / `cancelStale(convId)`.

**Regla 72hs** (`STALE_HOURS=72`, env):
- Cuando NOSOTROS mandamos (bot o agente) → `scheduleStale`: remove job `stale:{convId}` previo + add delayed.
- Cuando el usuario RESPONDE (inbound) → `cancelStale`.

**Worker `scheduler`** (job `stale:{convId}` dispara):
```
1. cargar conversation
2. si status=='cerrada' o state=='estancada' → no-op
3. state='estancada' ; publish bus → aparece en "Llamadas 72hs"
```

Aplica con bot y con humano (un agente también puede quedar sin respuesta). Jobs persistentes en Redis (sobreviven restarts).

**Integración sub-proyecto 1**: `/leads/stale` pasa a filtrar `state='estancada' AND status != 'cerrada'` (estado real, no heurística por `lastMessageAt`).

**Reusable**: el mecanismo schedule/cancel de jobs demorados lo reusa el sub-proyecto 4 para recordatorios 24hs.

---

## 9. Inyector de webhooks simulados

`scripts/sim-inbound.ts` — CLI que arma un payload con la forma real del provider y hace `POST /webhooks/:channel` (con `CHANNELS_VERIFY_SIGNATURE=false`). Ejerce el pipeline completo (dedup → debounce → motor → outbound → sim transport).

Modos:
```
pnpm sim:inbound --channel whatsapp --user wa-123 --text "tuve un accidente"   # un mensaje
pnpm sim:inbound --script happy-transito                                        # conversación guionada
pnpm sim:inbound --stream --interval 5                                          # stream demo
```

Guiones (`scripts/scripts/*.json`): `happy-transito` (camino feliz → handoff), `rechazo` (→ close), `silencio` (un mensaje y para, para probar 72hs con `STALE_HOURS` chico).

Fixtures compartidos con los tests de adapters (`channels/__fixtures__/`).

**Deprecación**: `mock:stream` + el route `/internal/notify` del sub-proyecto 1 quedan reemplazados por `sim:inbound` (pipeline real) y se eliminan.

---

## 10. Testing

**Unit (puro)**: `machine` (transiciones válidas/inválidas), `stub-policy` (decisión por estado+keyword), `channels/*` (`parseWebhook` por fixture + verificación de firma HMAC).

**Integración (PG+Redis)**:
- Ingesta: `POST /webhooks/whatsapp` con fixture → crea contact+identity+conversation + message; postear dos veces el mismo `providerMessageId` → un solo mensaje (dedup).
- Processor: conversación sembrada + mensajes → `processor.step` directo → outbound + estado/materia/viabilidad correctos.
- Outbound: encolar → worker sim-transport → `status='delivered'`.
- Scheduler: `scheduleStale` con delay chico → `state='estancada'`; `cancelStale` tras inbound → no dispara.
- Debounce: 3 inbounds rápidos con `INGEST_DEBOUNCE_MS=50` → un solo `processor.step`.

**E2E (pipeline completo)**: levantar el worker in-process, postear un guion happy-path al webhook, esperar el outbound del bot, verificar reply + estado + handoff. Caso `rechazo` → `close`.

**Disciplina BullMQ**: `queue.close()` + `worker.close()` + `redis.quit()` en `afterAll` (evita que vitest cuelgue). `fileParallelism:false` ya está. Delays por env en ms → tests rápidos/deterministas.

**Regresión sub-proyecto 1** (30 tests siguen verdes): el route de mensajes encola best-effort (sigue 201); `/leads/stale` usa estado real (actualizar su test); se elimina `mock:stream`/`internal-notify` (sin tests asociados).

**CI**: ya corre Postgres+Redis; los workers se levantan/cierran dentro de los tests.

---

## 11. Criterios de aceptación

- [ ] `POST /webhooks/:channel` con payload válido crea/resuelve contacto+identidad+conversación y persiste el mensaje; reintento del provider (mismo `providerMessageId`) no duplica.
- [ ] 3 mensajes en ráfaga producen un solo paso del motor (debounce).
- [ ] Con sim mode, un mensaje entrante dispara la respuesta automática del bot, visible en el panel por WebSocket.
- [ ] El bot recorre el camino feliz (saludo → detecta materia → viable → ofrece cita → handoff a humano) vía `sim:inbound --script happy-transito`.
- [ ] Un "no gracias" lleva a `follow_up=rechazo` + conversación cerrada.
- [ ] Cuando un agente toma la conversación, el bot deja de auto-responder; al soltarla, vuelve.
- [ ] Sin respuesta tras `STALE_HOURS` → `state='estancada'` y la conversación aparece en "Llamadas 72hs".
- [ ] La respuesta del agente desde el panel se encola para envío por el canal (sim: delivered).
- [ ] Los 4 adapters parsean su fixture correctamente; firma Meta validada en prod.
- [ ] CI verde (unit + integración + e2e); los 30 tests del sub-proyecto 1 siguen pasando.

---

## 12. Fuera de alcance (sub-proyectos posteriores)

Motor de IA / NLU real (sub-proyecto 3, reemplaza `stub-policy`) · agendamiento automático + Google Calendar (sub-proyecto 4) · recordatorios 24hs · Legal Surf + Drive (sub-proyecto 5) · media saliente del bot · descarga/procesamiento de media entrante · conexión real a Meta/TikTok (se enchufa con credenciales) · orden estricto de envío por conversación.
