# Sub-proyecto 4 — Agendamiento por bot + recordatorios configurables (Fase 4 / config "A")

**Fecha:** 2026-06-05
**Branch sugerida:** `sub-proyecto-4-agendamiento`
**Cubre:** núcleo de la Fase 4 (Agendamiento) del presupuesto + la base de configuración desde panel ("A"), acotada a automatización/recordatorios.

---

## 1. Objetivo y alcance

Cerrar entrevistas de forma automatizada: el bot ofrece horarios reales por WhatsApp, el lead elige, la plataforma agenda la cita y crea el evento en Google Calendar, y manda recordatorios escalonados configurables desde el panel.

Prioridades del cliente que sirve (ver memoria `prioridades-proyecto-cliente`): automatización de mensajes, cerrar entrevistas, todo configurable desde el panel.

### Entra en este sub-proyecto
- **Booking por bot/WhatsApp (auto-agenda):** ofrece slots → lead elige → crea cita + evento Google.
- **Google Calendar real:** free/busy para disponibilidad + crear evento, detrás de una interfaz `CalendarProvider` (testeable/sim en CI).
- **Recordatorios escalonados 24h/2h** (informativos), cadencia + mensaje configurables.
- **Config "A"** editable desde panel, acotada a reglas de recordatorio/automatización.

### Fuera de alcance (rounds futuros)
- Confirmación SÍ/NO/DUDA en el recordatorio.
- Reprogramación por el lead.
- Lista de espera al cancelar (sobre leads-72h).
- ABM de oficinas/horarios desde panel.
- Editor de templates del bot conversacional.
- Calendar propio (reemplaza a Google más adelante).
- Override de agente (crear/reprogramar/cancelar citas desde panel) — la Agenda es read-only este round.

### Decisiones tomadas
- **Enfoque A**: booking determinista (la IA solo decide intención), reglas tipadas.
- **Auth Google:** el estudio usa **Gmail común** (no Workspace) → **OAuth a una sola cuenta Google del estudio**; los agentes **comparten su calendario** con esa cuenta. Un único refresh token, no OAuth por agente.
- **Google es transitorio:** todo detrás de `CalendarProvider` para swappear al calendar propio después sin reescribir.

---

## 2. Arquitectura y componentes

Sigue el patrón modular existente (`src/modules/<x>/routes.ts`) y el patrón de seams por interfaz (`Policy`, adaptadores de canal).

### Backend
1. **`calendar/` (paquete nuevo) — el seam.**
   - `CalendarProvider` interface.
   - `GoogleCalendarProvider` — impl real (OAuth cuenta del estudio, free/busy, crear/borrar evento).
   - `SimCalendarProvider` — determinista para CI/demos.
   - Factory `createCalendarProvider()` selecciona por flag `CALENDAR_SIM` / ausencia de credenciales (igual que `CHANNELS_SIM` / `AI_ENABLED`).

2. **`modules/scheduling/` — lógica de agendamiento.**
   - `availability.ts`: cruza free/busy con horario de oficina → slots libres.
   - `booking.ts`: ejecutores de las acciones `offerSlots` / `bookSlot`.
   - `routes.ts`: API para el panel (citas read-only).

3. **`modules/automation/` — config "A" + motor de recordatorios.**
   - `rules.ts`: CRUD de `automation_rules`, validado con zod.
   - reminder worker: BullMQ delayed jobs (patrón de `engine/scheduler.ts`).
   - `routes.ts`: API CRUD para el panel.

4. **`engine/booking-policy.ts` — decorator de `Policy`.**
   - Envuelve la policy inyectada (aiPolicy/stub). Intercepta el parseo determinista de la elección de slot cuando hay oferta activa; si no, delega.

### Frontend (panel)
- **`features/automation/AutomationPage.tsx`** (`/automatizacion`): editor de reglas de recordatorio.
- **`features/scheduling/AgendaPage.tsx`** (`/agenda`, hoy `StubPage`): citas read-only.

### Integración con lo existente
- El contrato de `Policy` no cambia. La acción nueva `offerSlots` se suma a `engine/policy.ts` (`Action`).
- El processor (`engine/processor.ts`) gana ejecutores para `offerSlots` y `bookSlot`, con `CalendarProvider` inyectado.
- `runtime.ts` inyecta el `CalendarProvider` (como ya inyecta la `Policy`); la cadena de policy pasa a ser `bookingPolicy(selectPolicy())`.

---

## 3. Modelo de datos

Reusa `appointments`, `offices`, `conversations`, `users`. Agrega lo mínimo.

### Tablas nuevas

**`automation_rules`** (config "A", editable desde panel)

| col | tipo | nota |
|---|---|---|
| id | uuid pk | |
| name | text | ej. "Recordatorio 24h" |
| event | enum `automation_event` | `appointment_created` (único este round; enum extensible) |
| offsetMinutes | int | relativo a `appointments.scheduledAt`; negativo = antes (−1440 = 24h, −120 = 2h) |
| sendWindowStart | time, null | inicio ventana de envío (ej. 18:00) |
| sendWindowEnd | time, null | fin ventana (ej. 21:00) |
| channel | enum `channel` | default `whatsapp` |
| message | text | con placeholders `{nombre} {fecha} {hora} {oficina} {direccion}` |
| enabled | bool | on/off desde panel |
| createdAt / updatedAt | timestamptz | |

**`calendar_credentials`** (1 fila — cuenta Google del estudio)
- id, accountEmail (text), refreshToken (text, **cifrado at-rest** con `CALENDAR_TOKEN_KEY`), accessToken (text, null), expiresAt (timestamptz, null), createdAt/updatedAt.

**`settings`** (key-value para escalares globales)
- key (text pk), value (jsonb). Validado con zod por key. Seed: `slots_ofrecidos`=3, `slot_duration_min`=60, `booking_horizon_days`=14.

### Columnas agregadas
- `users`: `googleCalendarId text` (calendario compartido del agente; null = no agenda citas).
- `offices`: `bookingHours jsonb` (horario por día, ej. `{"mon":[["09:00","18:00"]], ...}`), `slotDurationMin int` (override opcional).

### Cambios a `appointments` (ya existe)
- `status text` → **enum `appt_status`**: `pendiente | agendada | cancelada | cumplida | no_show`.
- Resto sin cambios (ya tiene `conversationId`, `contactId`, `office`, `agentId`, `scheduledAt`, `googleEventId`, `createdAt`).

### Estado de conversación
- Reusa el estado `agendando` (ya existe, edge `viable→agendando`) para "esperando elección de slot".
- Al confirmar la cita se setea `conversations.status = 'agendada'` (ya existe en `CONV_STATUS`, se setea directo como `handoff`/`close` — sin tocar `CONV_STATE` ni la máquina). El bot deja de auto-procesar esa conversación (igual que `abierta_humano`/`cerrada`).
- `conversations`: agregar `bookingOffer jsonb` (null normal; cuando hay oferta activa = `{ slots: [{startISO, agentId, office}], offeredAt }`).

### Idempotencia de recordatorios
Sin tabla extra. Jobs BullMQ con jobId determinista `rem_<ruleId>_<apptId>` (patrón `scheduleStale`). Cancelar cita → `remove(jobId)`.

### Disponibilidad
No se persiste. Se calcula on-demand: Google free/busy (`users.googleCalendarId`) × `offices.bookingHours`.

---

## 4. Flujo de booking

Tres capas: **intención (IA)** → **cálculo/parseo (determinista)** → **efectos (processor)**.

### Capa 1 — Policy (intención)
`ai-policy.ts` gana una rama: cuando el lead **acepta** la cita, emite la acción **`offerSlots`**. La IA no inventa horarios — solo señala "quiere agendar". `stubPolicy` se extiende con la misma rama (keyword "sí"/"quiero cita") para e2e determinista.

### Capa 2 — Decorator `bookingPolicy` (parseo determinista, sin LLM)
Envuelve a la policy inyectada. Si la conversación tiene oferta activa (`bookingOffer` no null, estado `agendando`):
- parsea el mensaje del lead buscando la elección (número 1..N de la lista ofrecida).
- válida → emite **`bookSlot{slot}`**.
- inválida → re-pide ("elegí 1, 2 o 3"); tras K=2 intentos fallidos → `handoff`.
- **No pasa por la IA** mientras espera la elección.

Sin oferta activa → delega a la policy interna (aiPolicy/stub).

### Asignación de oficina/agente
El lead elige **horario, no oficina/agente** (la selección explícita de oficina quedó fuera de alcance). `availability.ts` agrega slots de **todos los agentes con `googleCalendarId`**; cada slot lleva su `agentId` y su `office` (la `users.office` del agente). Al elegir un horario, se agenda con ese agente/oficina. Si más de un agente está libre en el mismo horario, se desempata por orden estable (round-robin futuro). Selección de oficina por el lead = round futuro.

### Capa 3 — Processor (efectos, con `CalendarProvider` inyectado)
- **`offerSlots`:** `availability.ts` calcula N (=`settings.slots_ofrecidos`) slots libres (free/busy × horario oficina × horizonte) entre todos los agentes con calendario, arma lista numerada con template, persiste `bookingOffer` (slots `{start, agentId, office}` + offeredAt), `setState agendando`, responde.
- **`bookSlot`:** **re-valida** el slot contra free/busy en vivo →
  - libre → inserta `appointment` (`pendiente`), crea evento Google con id determinista `pys-<apptId>`, al éxito pasa la cita a `agendada` + guarda `googleEventId`, **programa los jobs de recordatorio** (uno por `automation_rule` enabled), limpia `bookingOffer`, setea `conversations.status='agendada'`, responde confirmación con dirección/contexto.
  - ocupado (race) → "ese horario se ocupó", recalcula y vuelve a `offerSlots`.

### Auto-sanado
`bookSlot` siempre re-valida contra free/busy en vivo → una oferta stale se corrige sola por el camino de "ocupado".

### Camino feliz
```
lead: "me chocaron" → IA: viable + "¿querés cita?" (ya existe)
lead: "sí"          → IA: offerSlots → processor ofrece: "1) Mar 10h  2) Mar 15h  3) Mié 11h"
lead: "2"           → bookingPolicy: bookSlot{2} → processor: crea cita+evento, agenda recordatorios, confirma
                      [24h antes] worker → recordatorio   [2h antes] worker → recordatorio
```

---

## 5. `CalendarProvider` + worker de recordatorios

### Interfaz
```ts
interface TimeRange { start: Date; end: Date }
interface BusyInterval { start: Date; end: Date }
interface CalendarEvent { start: Date; end: Date; summary: string; description?: string }

interface CalendarProvider {
  freeBusy(calendarIds: string[], range: TimeRange): Promise<Record<string, BusyInterval[]>>;
  createEvent(calendarId: string, evt: CalendarEvent & { id?: string }): Promise<{ eventId: string }>;
  deleteEvent(calendarId: string, eventId: string): Promise<void>;
}
```

### `GoogleCalendarProvider` (`googleapis`)
- OAuth2 client con el refresh token de `calendar_credentials` (descifrado). Auto-refresca access token y reescribe expiry/token en la fila.
- `freeBusy` → `calendar.freebusy.query`; `createEvent` → `events.insert` (con `id` cliente para idempotencia); `deleteEvent` → `events.delete`.
- **Setup OAuth (única pieza interactiva, 1 vez):** ruta admin `GET /admin/calendar/connect` → consent Google → callback `GET /admin/calendar/callback` guarda el refresh token.

### `SimCalendarProvider`
Free/busy fijo en memoria, `createEvent` devuelve id sintético, registra en memoria. Se elige con `CALENDAR_SIM=true` o sin credenciales. Los tests nunca pegan a Google.

### Worker de recordatorios (cola nueva `reminders`)
- **Al agendar (`bookSlot`):** por cada `automation_rule` enabled:
  - `fireAt = scheduledAt + offsetMinutes`, ajustado a `sendWindow` si está seteada (si cae fuera, al inicio de ventana del día), en la **tz de la oficina** (`offices.timezone`; dep nueva `luxon`).
  - jobId `rem_<ruleId>_<apptId>`, `delay = fireAt − now`.
  - si `fireAt` ya pasó (cita con <offset de anticipación) → **se saltea esa regla**.
- **Handler:** carga el `appointment`; si `status ∈ {cancelada, no_show, cumplida}` → skip (idempotente). Si `agendada` → renderiza `rule.message` con placeholders y **encola un saliente por el pipeline existente** (`messages` + cola `outbound`).
- **Cancelación:** al cancelar la cita → `remove(jobId)` de los recordatorios pendientes.
- **Idempotencia:** jobId determinista + re-chequeo de status. `removeOnComplete: true`.

---

## 6. Config "A" — API + panel

### Backend `modules/automation/`
- `GET /automation/rules` · `POST /automation/rules` · `PATCH /automation/rules/:id` · `DELETE /automation/rules/:id`.
- **Auth:** gateado a rol admin (reuso `loadUser` + check de `roleEnum`).
- **Validación zod:** `message` no vacío y solo con placeholders permitidos, `offsetMinutes` en rango, ventana válida, `channel` en enum.
- **Sin cache** (tabla chica, booking no es hot-path).
- **Seed:** 2 reglas default `enabled=true` — "Recordatorio 24h" (−1440, ventana 18–21h) y "Recordatorio 2h" (−120), mensajes en tono Prats & Simon. Anda out-of-the-box.

### Panel
- **`/automatizacion`** (`features/automation/AutomationPage.tsx`): lista de reglas (cards) con nombre, offset legible ("24 h antes"), ventana, canal, textarea del mensaje, toggle on/off, botón "Nueva regla". Helper de placeholders (chips). Guardar → `PATCH`. Reusa `ui/components.tsx`, `lib/auth.tsx`, patrón de fetch existente. Sumar la ruta al `router.tsx`.
- **`/agenda`** (`features/scheduling/AgendaPage.tsx`, reemplaza `StubPage`): `GET /scheduling/appointments`, tabla read-only (fecha/hora, contacto, oficina, agente, estado).

### Escalares de agendamiento
`settings` (`slots_ofrecidos`, `slot_duration_min`, `booking_horizon_days`) se seedean con defaults y se exponen por API, **sin UI este round** (editables a nivel dato, no hardcodeados).

---

## 7. Manejo de errores

**Principio (igual que la `aiPolicy` actual): ningún fallo externo pierde al lead — degrada a handoff humano, nunca deja medio-estados.**

- **`freeBusy` falla** en `offerSlots` → responde `templates.derivacion` + `handoff`. No bloquea.
- **`createEvent` falla** en `bookSlot` → `appointment` queda `pendiente` (insertada antes del evento, con id determinista `pys-<apptId>` para retry idempotente, sin duplicar). Responde "hubo un problema, te contacta un asesor" + handoff. Solo al éxito pasa a `agendada`.
- **Sin credencial / refresh falla** → error de provider → mismo fallback; visible en el setup admin.
- **Race de slot** → re-valida en vivo → "ese horario se ocupó" + re-`offerSlots`.
- **Elección inválida** → re-pide; K=2 intentos → handoff.
- **`fireAt` pasado / fuera de ventana** → skip/posterga.
- **Config inválida** → zod → 400 (error handler existente).
- **TZ/DST:** todo en la tz de la oficina con `luxon`. Supuesto documentado: AR sin DST hoy.

---

## 8. Testing

### Unit
- `availability`: free/busy × horario oficina → slots. Bordes: todo ocupado, parcial, multi-día, horizonte, tz.
- `bookingPolicy`: oferta activa → parseo válido/inválido/fuera de rango, K-fail→handoff, delega sin oferta.
- `offerSlots`/`bookSlot` con `SimCalendarProvider`: crea cita+evento, programa recordatorios, race→re-oferta, fallo create→pendiente+handoff.
- recordatorios: cómputo `fireAt` + ventana + skip-pasado + tz + idempotencia del handler.
- `automation` rules: CRUD + validación zod + render de placeholders.
- `GoogleCalendarProvider`: `googleapis` mockeado (refresh de token, mapeo free/busy, insert idempotente).

### Integración
- Rutas `automation` (gating por rol, CRUD) y `scheduling` (listar citas).

### e2e (determinista)
- `CALENDAR_SIM=true` + `stubPolicy` (inyectado, patrón actual): `hola → viable → "sí" → offerSlots → "2" → cita creada + recordatorios programados`. Assert: fila `appointment` + jobs `rem_*` encolados.

### CI / config de tests
- `CALENDAR_SIM` se suma al `env` de `vitest.config.ts` (como `AI_ENABLED=false`). Sin credenciales Google → Sim automático.

---

## 9. Nuevas dependencias y env

- **deps:** `googleapis`, `luxon` (+ `@types/luxon`).
- **env nuevas:** `CALENDAR_SIM`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT`, `CALENDAR_TOKEN_KEY` (cifrado del refresh token). Documentar en `.env.example`. Sin ellas → modo Sim.

## 10. Riesgos / dependencias del cliente
- **Compartir calendarios:** cada agente debe compartir su Google Calendar con la cuenta del estudio (free/busy + crear eventos). Tarea del cliente, una vez.
- **Cuenta Google del estudio:** alguien con rol admin corre el connect OAuth una vez.
- **Sin esas piezas** la plataforma corre en `CALENDAR_SIM` (demo/CI), igual que canales en simulado.
