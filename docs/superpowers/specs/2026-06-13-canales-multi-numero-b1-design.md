# B1 — Canales multi-número + multi-proveedor (modelo + ruteo + WhatsApp Cloud multi-número)

**Fecha:** 2026-06-13
**Sub-proyecto:** B1 (primero de B = canales multi-número/proveedor). Ver pivote en `memory/pivote-motor-flujos-builder.md` y B en `memory/sub-proyecto-b-conexiones-canales.md`.
**Sigue a:** Sub-proyecto B (conexiones single-connection, mergeado a `main`). **Precede a:** B2 (adapter Evolution + QR), B3 (deploy VPS).

---

## 1. Objetivo

Romper el modelo actual "1 conexión por canal" para soportar **N números de WhatsApp** (y, por estructura, N cuentas por canal), cada uno con su propio **proveedor** (`cloud_api` oficial o `evolution`), sus propias credenciales y su propio **flujo de bot** asignable. B1 entrega el modelo de datos, el ruteo entrante/saliente y WhatsApp **Cloud API multi-número** funcionando; el adapter Evolution se integra en B2 sobre el seam que deja B1.

**Decisiones de producto que enmarcan B1 (cerradas en brainstorming 2026-06-13):**
- Evolution = números **separados** por proveedor (un número está en Cloud API **o** en Evolution, nunca ambos; no hay failover del mismo número).
- Flujo por número **asignable, con default** del canal como fallback.
- Modelo de datos **generalizado** (N conexiones por canal para todos los canales), **foco/QA en WhatsApp** ahora.

## 2. Alcance

**Dentro de B1:**
- Modelo de datos multi-conexión (drop `unique(channel)`, `provider`/`label`/`identityKey`/`flowId`, `conversations.connectionId`).
- Ruteo entrante por número (`recipientKey → connectionId`), firma HMAC y verify token por conexión.
- Ruteo saliente por conexión (creds + provider de la conexión del mensaje).
- Resolución de flujo por conexión con fallback a default del canal.
- Reescritura de `modules/connections/` (API CRUD de N conexiones) y panel `/conexiones` (lista dinámica).
- WhatsApp **Cloud API** multi-número probado end-to-end vía SIM.

**Fuera de B1 (explícito):**
- Adapter Evolution + ciclo de vida de instancia + QR → **B2**.
- Deploy al VPS / reverse proxy / TLS / webhooks públicos 24/7 → **B3**.
- TikTok `send` (sigue stub).
- QA a fondo de multi-cuenta IG/Messenger (el modelo lo soporta; el foco de testing es WhatsApp).

## 3. Modelo de datos

### 3.1 `channel_connections` (deja de ser 1-por-canal)
- **Quitar** `uniqueIndex('chconn_channel_idx')` sobre `channel`.
- **Agregar:**
  - `provider` — enum/text: `cloud_api` | `evolution` | `meta` | `tiktok`. Define qué transporte usa la conexión.
  - `label` — texto, lo escribe el admin al dar de alta (ej. "Previsionales", "Laboral CABA"). Manual, no autocompletado.
  - `identityKey` — texto **UNIQUE**. Llave de ruteo entrante: `phone_number_id` (cloud_api), `instanceName` (evolution, B2), `pageId` (meta). Único global para que un webhook entrante resuelva la conexión sin ambigüedad.
  - `flowId` — `uuid` FK → `flows.id`, **nullable**. Flujo asignado a este número; null = usar default del canal.
- **Quedan:** `id`, `channel`, `credentialsEnc`, `isActive`, `lastTestAt/Ok/Error`, `createdAt/updatedAt`.

### 3.2 `conversations` (gana identidad de número)
- **Agregar** `connectionId` — `uuid` FK → `channel_connections.id`.
- **Cambiar** índice único `(channelIdentityId, channel)` → **`(channelIdentityId, connectionId)`**. El mismo contacto que escribe a dos números tuyos genera **dos conversaciones separadas** (respeta "cada canal = conversación separada, sin auto-merge").
- `channel` se mantiene (denormalizado, conveniente para queries/filtros).

### 3.3 `channel_identities` — **sin cambios**
Sigue siendo la identidad del contacto en el canal (`channel` + `externalId`). La separación por número vive en `conversations.connectionId`, no acá.

### 3.4 `flows` — **sin cambios de tabla**
La asignación número→flujo vive en `connection.flowId`. `isDefault` (fallback global del canal) ya existe y se reusa.

## 4. Ruteo de entrada (webhook → conexión → conversación)

Meta postea todos los números de WhatsApp a la **misma** URL `/webhooks/whatsapp`. Hay que distinguir el número receptor.

- `NormalizedInbound` gana `recipientKey: string` — el identificador del número/cuenta que **recibió** el mensaje (`metadata.phone_number_id` en Cloud API). Lo extrae `adapter.parseWebhook`.
- `resolveConversation(inb)`:
  1. Resuelve conexión por `identityKey == inb.recipientKey`.
  2. Si **no hay conexión** que matchee, o la conexión **no está activa** → **descartar el mensaje + log** (no es un número nuestro o el número está apagado; no se ingresa ni contesta).
  3. Resuelve `channelIdentity` por `(channel, externalId)` (igual que hoy).
  4. Resuelve/crea conversación por `(channelIdentityId, connectionId)`, seteando `connectionId` y `channel`.
- **Firma HMAC (`CHANNELS_VERIFY_SIGNATURE`)**: parseo mínimo para obtener `phone_number_id` → cargar esa conexión → verificar firma con **su** `appSecret` (fallback a `config.metaAppSecret`). Robusto si los números viven en Meta Apps distintas; si comparten app, es el mismo secreto.
- **Verify token (GET challenge)**: el `verify_token` se matchea contra cualquier conexión **activa** del canal cuyo `verifyToken` coincida (fallback `config.metaVerifyToken`).
- **URL `/webhooks/:channel` no cambia** para Cloud API/Meta. (Evolution tendrá su ruta propia en B2.)

## 5. Ruteo de salida (outbound)

El worker outbound parte de una conversación que **ya tiene `connectionId`**:
1. Lee `conversation.connectionId` → carga la conexión (creds + `provider`).
2. Elige adapter por **`provider`**: `cloud_api`→WhatsApp Cloud, `meta`→IG/Messenger, `tiktok`→stub. (`evolution`→B2.)
3. `adapter.send(msg, creds)` con las creds de **esa** conexión.

- `connections.ts` gana `getConnectionById(id)`, `getCredsByConnection(id)`, `getConnectionByIdentityKey(key)`. El path de envío deja de usar `getActiveCreds(channel)`.
- **Switch SIM↔real pasa a ser por conexión:** conexión activa con creds → real; `CHANNELS_SIM=true` global **o** conexión inactiva/sin creds → SIM. (`CHANNELS_SIM` global se mantiene como override total.)

## 6. Resolución de flujo (trigger por número)

Al arrancar/avanzar el bot de una conversación (seam `flow-policy`/`runtime`, usando `conversation.connectionId`):
1. `connection.flowId` apunta a un flujo **activo** → ese flujo.
2. Si `flowId` es null, **o** apunta a un flujo borrado/inactivo → flujo `isDefault` activo del canal (**resiliente: cae al default**).
3. Si tampoco hay default → no corre bot (queda en cola humana / handoff).

## 7. API — `modules/connections/` (reescritura)

Todas `config:global` (admin). Secretos **write-only**, nunca en responses ni logs.

- `GET /connections` → lista N conexiones, enmascaradas (sin secretos): `id`, `channel`, `provider`, `label`, `identityKey` enmascarado, `isActive`, `lastTest*`, `flowId`.
- `POST /connections` → crear: valida, cifra creds (AES-256-GCM, `core/crypto.ts` existente), testea (`channels/test-connection.ts`), devuelve fila enmascarada. `identityKey` se deriva de las creds (phoneNumberId/pageId) y debe ser único.
- `PUT /connections/:id` → editar `label`, `flowId`, `isActive`, recargar creds.
- `POST /connections/:id/test` → re-test (GET Graph API wa/meta; tiktok soft-ok).
- `DELETE /connections/:id`.

`ConnectionStatus` (en `@pys/shared`) pasa de "por canal" a "por conexión": gana `id`, `provider`, `label`, `identityKey` (enmascarado), `flowId`. Se mantiene el enmascarado de secretos (hardening del review de sub-proy B).

## 8. Panel `/conexiones` (admin-only)

De tarjetas fijas (1/canal) → **lista dinámica de N conexiones**.
- **Lista**: filas por conexión → `label`, canal, `provider`, número/`identityKey` enmascarado, estado (🟢 activa / ⚪ apagada / 🔴 último test falló), flujo asignado.
- **Alta** ("+ Conexión"): elegir canal → elegir `provider` (WhatsApp: `cloud_api` o `evolution`; IG/Msgr: `meta`; TikTok: `tiktok`) → form de creds según provider + `label` (manual) + dropdown **flujo asignado** (flujos del canal; **vacío = default del canal**). Secretos write-only.
- **Editar**: label, flujo, recargar creds, activar/desactivar; botones **Test** y **Borrar**.
- **Evolution**: el alta con `provider=evolution` (QR, sin token) queda **deshabilitada / "próximamente"** en B1; se completa en B2.

## 9. Migración y retrocompat

**Migración 0007:**
- `channel_connections`: drop `uniqueIndex(channel)`; add `provider`, `label`, `identityKey` (unique), `flowId` FK.
  - Backfill filas existentes: `provider` = `cloud_api` (whatsapp) / `meta` (instagram·messenger) / `tiktok`; `label` = nombre del canal; `identityKey` = derivado de creds cifradas (phoneNumberId/pageId) vía paso de migración de datos. Si no se puede derivar, marcar la conexión para re-test/recarga.
- `conversations`: add `connectionId` **nullable** → backfill matcheando por `channel` a la (única) conexión existente del canal → set índice único `(channelIdentityId, connectionId)`, drop el viejo `(channelIdentityId, channel)`.

**Retrocompat:**
- Las conexiones de sub-proy B siguen operando como 1 conexión `cloud_api`/`meta` con su `identityKey`.
- `CHANNELS_SIM` global se mantiene como override.

## 10. Testing (TDD, patrón del repo)

- **Unit** `connections.ts`: crear/listar/borrar/`getByConnection`/`getByIdentityKey` con N conexiones; unicidad de `identityKey`.
- **Unit** ruteo: `recipientKey → connectionId`; descarte + log si no matchea o conexión inactiva.
- **Unit** resolución de flujo: `connection.flowId` activo → default → none.
- **Unit** firma HMAC por conexión (secreto de la conexión correcta).
- **E2E**: 2 números WhatsApp Cloud, mismo contacto escribe a ambos → **2 conversaciones separadas**, cada una responde con su flujo asignado (vía SIM, `sim:inbound` con `recipientKey`).
- **Outbound**: cada conversación envía con las creds de **su** conexión.

**Gotchas a respetar:**
- Matar workers BullMQ leftover antes de la suite (roban jobs de Redis, rompen `e2e.pipeline`).
- Flake `e2e 'camino feliz'` es preexistente y load-sensitive (no es regresión).
- **NO tocar el processor** (bug watermark µs es load-bearing; los flujos toleran el prefijo concatenado).
- Ningún secreto en responses ni logs (mantener enmascarado y errores de `send` con string fijo).

## 11. Riesgos y notas

- **Firma HMAC pre-parse**: parsear payload para obtener `phone_number_id` antes de verificar firma significa procesar bytes no verificados. Mitigación: parseo mínimo y defensivo (solo lectura del `phone_number_id`); el cuerpo completo se ingresa recién tras verificar. Aceptable porque el payload Meta es JSON acotado.
- **`identityKey` único global**: si dos conexiones declaran el mismo `phone_number_id`/`pageId` (error de carga), el unique lo rechaza — feedback claro en el alta.
- **Sin Evolution todavía**: el `provider=evolution` existe en el modelo pero el adapter no; intentar activarlo en B1 debe fallar limpio ("disponible en B2").
