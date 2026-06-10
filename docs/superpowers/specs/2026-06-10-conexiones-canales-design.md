# Spec — Sub-proyecto B: Conexiones de canales

**Fecha:** 2026-06-10
**Estado:** Aprobado (brainstorming)
**Branch:** `motor-flujos-builder` (continúa; aún sin mergear)
**Depende de:** P1 (motor) — independiente de P1.5 (builder).

## Contexto

Hoy los adapters de canal (`packages/backend/src/channels/`) leen credenciales de **env global**
(`process.env.WA_PHONE_ID`/`WA_TOKEN`/`META_PAGE_TOKEN`) directo en `send()`, y por default corren
en **modo SIM** (`config.channelsSim`). No hay forma de conectar cuentas desde el panel, ni
credenciales persistidas, ni cifrado. Este sub-proyecto agrega un subsistema de **conexiones**:
el admin carga credenciales por canal desde el panel, se guardan **cifradas** en la DB, y los
adapters las usan para mandar/recibir de verdad — pasando de SIM a real **por canal**.

⚠️ Operativo (no código): conectar de verdad exige, de tu lado, una app de Meta en modo Live
(WhatsApp Cloud API / FB Login) y un **webhook con URL pública HTTPS** (localhost no recibe).

## Decisiones cerradas (brainstorming)

- **Carga manual de tokens** (no OAuth / Embedded Signup).
- **Una conexión por canal** (whatsapp / instagram / messenger / tiktok).
- Credenciales **cifradas** en DB con **AES-256-GCM**, key en env `CHANNELS_TOKEN_KEY`.
- Adapters leen credenciales **inyectadas** (no importan la DB); el worker/route las resuelve.
- Switch **SIM↔real por canal**: real sii hay conexión activa con credenciales.
- **verify token** y **app secret** por conexión (webhook GET challenge + firma HMAC POST).
- **Test real al guardar**: llamada a la API de la plataforma → ok/error.
- **TikTok: stub** — guarda credenciales, `send` sigue no-op; test = soft-ok.
- El GET de conexiones **nunca** devuelve secretos (estado enmascarado).

## Componentes

### 1. Cifrado — `core/crypto.ts`

AES-256-GCM. Key de `CHANNELS_TOKEN_KEY` (32 bytes en hex = 64 chars). Carga **lazy**: la key
solo se exige al primer encrypt/decrypt (los tests sin conexiones no la tocan; al vitest se le
pone una key dummy).

```ts
export function encryptJson(obj: unknown): string;   // -> base64(iv ‖ authTag ‖ ciphertext)
export function decryptJson(blob: string): unknown;  // inverso; throw si la key/tag no validan
```

IV aleatorio de 12 bytes por encrypt. Formato del blob: `base64( iv[12] ‖ authTag[16] ‖ ct )`.

### 2. Datos — tabla `channel_connections` (migración nueva)

```ts
export const channelConnections = pgTable('channel_connections', {
  id: uuid('id').defaultRandom().primaryKey(),
  channel: channelEnum('channel').notNull(),            // unique → una por canal
  credentialsEnc: text('credentials_enc').notNull(),    // blob AES-GCM (NUNCA jsonb plano)
  isActive: boolean('is_active').notNull().default(false),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestOk: boolean('last_test_ok'),
  lastTestError: text('last_test_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ channelIdx: uniqueIndex('chconn_channel_idx').on(t.channel) }));
```

**Formas de credencial** (objeto descifrado, solo backend) — tipos en `@pys/shared`:

```ts
export interface WhatsappCreds { phoneNumberId: string; accessToken: string; verifyToken: string; appSecret: string }
export interface MetaCreds { pageAccessToken: string; pageId: string; igAccountId?: string; verifyToken: string; appSecret: string }
export interface TiktokCreds { appKey: string; appSecret: string; accessToken: string }
export type ChannelCreds = WhatsappCreds | MetaCreds | TiktokCreds;
```

(instagram y messenger usan `MetaCreds`.)

### 3. Servicio — `channels/connections.ts`

```ts
export interface ConnectionStatus { channel: Channel; configured: boolean; isActive: boolean; lastTestAt: string | null; lastTestOk: boolean | null; lastTestError: string | null }

/** Conexión activa con credenciales descifradas, o null si no hay/está inactiva. */
export async function getActiveCreds(channel: Channel): Promise<ChannelCreds | null>;
/** Credenciales descifradas (activa o no) — uso interno (test, verify token). */
export async function getCreds(channel: Channel): Promise<ChannelCreds | null>;
/** Cifra y upserta (una fila por canal). No corre test. */
export async function saveConnection(channel: Channel, creds: ChannelCreds, isActive: boolean): Promise<void>;
/** Estado enmascarado de todos los canales (sin secretos). */
export async function listStatus(): Promise<ConnectionStatus[]>;
/** Borra la conexión del canal. */
export async function removeConnection(channel: Channel): Promise<void>;
/** Persiste el resultado del último test. */
export async function recordTest(channel: Channel, ok: boolean, error: string | null): Promise<void>;
```

`getActiveCreds`/`getCreds` descifran `credentialsEnc`. Cache: por ahora se lee+descifra por
llamada (volumen bajo); cache con invalidación = mejora futura (anotar).

### 4. Test de conexión — `channels/test-connection.ts`

```ts
export async function testConnection(channel: Channel, creds: ChannelCreds): Promise<{ ok: boolean; error?: string }>;
```

- **whatsapp**: `GET https://graph.facebook.com/v20.0/{phoneNumberId}?access_token={accessToken}` → ok si `res.ok`.
- **instagram / messenger**: `GET https://graph.facebook.com/v20.0/{pageId}?access_token={pageAccessToken}` → ok si `res.ok`.
- **tiktok**: soft-ok → `{ ok: true }` (con nota; el send sigue stub). No llama API.
- Cualquier excepción → `{ ok: false, error }`. **Nunca** incluye la credencial en el error.

### 5. Refactor de adapters + webhook (el seam)

**`ChannelAdapter.send` recibe credenciales inyectadas** (en `channels/types.ts`):

```ts
send(msg: OutboundMessage, creds?: ChannelCreds): Promise<SendResult>;
```

- Sin `creds` (o `config.channelsSim === true`) → `simSend(msg)`.
- Con `creds` → HTTP real usando esos valores (no `process.env`).
  - whatsapp: usa `creds.phoneNumberId` + `creds.accessToken`.
  - meta: usa `creds.pageAccessToken`.
  - tiktok: ignora creds, devuelve el stub `'TikTok send no implementado'`.

**Worker outbound** (`workers/runtime.ts`): antes de `adapter.send`, resuelve credenciales:

```ts
const creds = await getActiveCreds(channel);
const res = await getAdapter(channel).send({ channel, externalUserId, text }, creds ?? undefined);
```

(`config.channelsSim` se mantiene como master-override: si está, no se pasan creds.)

**Webhook GET verify** (`modules/webhooks/routes.ts`): la ruta resuelve el verify token de la
conexión (fallback `config.metaVerifyToken`) y compara/echo del challenge — en vez de delegar en
`adapter.verify` (que hoy usa el token global). Lógica centralizada en la ruta:
- meta channels (whatsapp/instagram/messenger): `hub.mode==='subscribe' && hub.verify_token === expected` → echo `hub.challenge`.
- tiktok: echo `challenge` si viene.
`expected` = `(await getCreds(channel))?.verifyToken ?? config.metaVerifyToken`.
(`adapter.verify` queda sin uso en la ruta; se puede dejar o quitar — decisión del plan.)

**Webhook POST firma HMAC**: `appSecret` por conexión (fallback `config.metaAppSecret`):

```ts
const secret = (await getCreds(channel))?.appSecret ?? config.metaAppSecret;
const ok = verifyMetaSignature(req.rawBody ?? Buffer.alloc(0), sig, secret);
```

### 6. Backend — `modules/connections/routes.ts` (permiso `config:global`)

- `GET /connections` → `ConnectionStatus[]` (los 4 canales; **sin secretos**).
- `PUT /connections/:channel` → body = creds del canal (validado con zod por canal) + `isActive`.
  Cifra, upserta, corre `testConnection`, persiste el resultado (`recordTest`), devuelve el
  `ConnectionStatus`. Reemplaza el set completo de credenciales.
- `POST /connections/:channel/test` → re-corre `testConnection` con las creds guardadas, persiste, devuelve estado.
- `DELETE /connections/:channel` → `removeConnection`, 204.

Registrar `connectionsRoutes` en `app.ts`. Validación zod del body por canal (whatsapp/meta/tiktok
shapes). Canal inválido → 404.

### 7. Panel — página `/conexiones` (admin-only)

- Ruta nueva en `router.tsx` + item de nav `adminOnly` en `AppLayout` + guard de rol en la página
  (mismo patrón que `/flujos`: si no admin → "solo administradores").
- 4 tarjetas (WhatsApp / Instagram / Messenger / TikTok). Cada una: form con los campos del canal,
  toggle **Activo**, botón **Guardar** (PUT → cifra+test), botón **Probar** (POST test), estado
  (configurado/sim, 🟢/⚪ activo, último test ok/error).
- **Secretos write-only**: no se prellenan. Muestra "tiene credenciales: sí/no". Guardar reemplaza
  el set completo (admin reingresa los campos al actualizar).
- Cliente `connectionsApi.ts` (list/save/test/remove) sobre `api`.

### 8. Config / env

- Nueva env `CHANNELS_TOKEN_KEY` (64 hex chars = 32 bytes). En `config.ts`:
  `channelsTokenKey: process.env.CHANNELS_TOKEN_KEY ?? ''`.
- `vitest.config.ts`: agregar `CHANNELS_TOKEN_KEY` con un valor dummy de 64 hex para los tests de
  crypto/connections.
- `.env` (dev): el usuario agrega su `CHANNELS_TOKEN_KEY` (generable con `openssl rand -hex 32`).

## Flujo de datos

- **Configurar:** admin en `/conexiones` → PUT `/connections/whatsapp` con creds → backend cifra,
  upserta, testea (GET a Graph API), guarda resultado → panel muestra estado.
- **Recibir:** plataforma → `GET /webhooks/whatsapp` (verify token de la conexión) → suscribe;
  luego `POST /webhooks/whatsapp` (firma con appSecret de la conexión) → pipeline existente.
- **Enviar:** worker outbound → `getActiveCreds(channel)` → `adapter.send(msg, creds)` → HTTP real
  (o SIM si no hay conexión activa).

## Manejo de errores

- Sin `CHANNELS_TOKEN_KEY` al cifrar/descifrar → error claro (`crypto.ts` lo valida). No bloquea
  el arranque (lazy).
- `testConnection` falla → se guarda `lastTestOk=false` + `lastTestError`; la conexión igual queda
  guardada (el admin puede corregir y re-testear).
- `send` real falla → el worker outbound ya reintenta (3x backoff) y marca `failed` (sin cambios).
- Credencial corrupta/no descifrable → `getCreds` devuelve null (loguea sin el blob) → cae a SIM.

## Seguridad

- Credenciales **cifradas** (AES-256-GCM) en DB; key fuera de la DB (env).
- `GET /connections` y el panel **nunca** reciben secretos (solo estado enmascarado).
- Tokens/keys **nunca** a logs (ni en errores de test/send/decrypt).
- Permiso `config:global` (admin) en todas las rutas de conexiones.

## Testing

- **crypto:** `encryptJson`→`decryptJson` round-trip; blob distinto cada vez (IV aleatorio);
  tag inválido → throw.
- **connections service:** `saveConnection` cifra y upserta (único por canal); `getCreds`/`getActiveCreds`
  descifran; `getActiveCreds` devuelve null si inactiva; `listStatus` sin secretos.
- **rutas:** PUT guarda + corre test (fetch mockeado) + estado; GET enmascarado (no leak); DELETE 204;
  agente → 403.
- **adapters:** `send` con creds → fetch real mockeado (usa los valores de creds); sin creds → SIM.
- **webhook verify:** GET con verify token de conexión (mockeada) → challenge; token erróneo → 403.
- **testConnection:** whatsapp/meta con fetch mock ok→{ok:true}, !ok→{ok:false}; tiktok → soft-ok.
- **suite completa verde** (nada previo roto; tests sin conexiones siguen en SIM).

## Criterios de aceptación

1. Admin en `/conexiones` carga credenciales de un canal, Guarda → se cifran en DB y corre un test que muestra ok/error.
2. `GET /connections` y el panel nunca exponen secretos (solo estado).
3. Con una conexión whatsapp activa, el worker outbound manda por HTTP real con esas credenciales (verificable con fetch mock en test); sin conexión → SIM.
4. El webhook GET verifica con el verify token de la conexión; el POST valida firma con el appSecret de la conexión.
5. TikTok: credenciales se guardan; `send` sigue stub; test = soft-ok.
6. `DELETE /connections/:channel` borra; rutas admin-only.
7. Suite backend verde; credenciales nunca en logs.

## Fuera de alcance

- OAuth / Meta Embedded Signup / FB Login.
- Múltiples conexiones por canal.
- TikTok send real (API gated).
- Prellenado/edición parcial de secretos (siempre se reemplaza el set).
- Cache de credenciales descifradas (se lee por llamada; cache = mejora futura).
- Rotación de `CHANNELS_TOKEN_KEY` / re-cifrado masivo.
