# Conectar canales en vivo (WhatsApp / Instagram / Messenger / TikTok)

Guía para pasar los canales de **modo simulado** a **producción real**. El código ya
integra Graph API (WhatsApp/IG/Messenger). Solo falta configuración + credenciales.

> **Estado de cada canal**
> | Canal | Entrante (webhook) | Saliente (envío) |
> |-------|--------------------|------------------|
> | WhatsApp | ✅ real (Graph v20) | ✅ real (Graph v20) |
> | Instagram | ✅ real (Meta adapter) | ✅ real (Meta adapter) |
> | Messenger | ✅ real (Meta adapter) | ✅ real (Meta adapter) |
> | TikTok | ✅ parse webhook | ⛔ **stub** — envío no implementado |

---

## 1. El interruptor maestro: `CHANNELS_SIM`

- `CHANNELS_SIM=true` (default) → **todos** los envíos van a `sim-transport` (mock, `sim-<n>`).
- `CHANNELS_SIM=false` → el worker usa el adaptador real con las credenciales activas.
  Si un canal no tiene credenciales activas guardadas, igual cae a simulado para ese canal.

> En `packages/backend/src/workers/runtime.ts:41` —
> `config.channelsSim ? undefined : (await getActiveCreds(channel))`.

**Dejar `CHANNELS_SIM=true` en local/dev.** Poner `false` solo donde haya credenciales reales.

---

## 2. Requisitos previos (una vez)

1. **Clave de cifrado** — `CHANNELS_TOKEN_KEY` (64 hex). Sin esto no se guardan conexiones.
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Ya está seteada en `.env` local. En prod, generar una nueva y **no perderla**
   (si cambia, las credenciales cifradas en DB quedan ilegibles).

2. **Firma de webhooks** — `CHANNELS_VERIFY_SIGNATURE=true` en producción
   (valida `x-hub-signature-256` HMAC-SHA256 contra el `appSecret` del canal).

3. **URL pública** — el backend debe ser alcanzable por Meta/TikTok (HTTPS).
   Webhooks: `GET/POST https://TU-DOMINIO/webhooks/:channel`
   donde `:channel` ∈ `whatsapp | instagram | messenger | tiktok`.

---

## 3. Cargar credenciales (panel → `/conexiones`, solo admin)

No se tocan archivos: se cargan desde el panel. Al guardar (PUT) se **cifra y se testea**
la credencial contra Graph API; el resultado queda en `lastTestOk` / `lastTestError`.

### WhatsApp — `WhatsappCreds`
| Campo | De dónde sale |
|-------|---------------|
| `phoneNumberId` | WhatsApp Manager → número |
| `accessToken` | token permanente de la app/system user |
| `verifyToken` | string que elijas (lo repetís en Meta al suscribir webhook) |
| `appSecret` | App settings → Basic → App Secret |

### Instagram / Messenger — `MetaCreds`
| Campo | De dónde sale |
|-------|---------------|
| `pageAccessToken` | Page Access Token (long-lived) |
| `pageId` | ID de la página de Facebook |
| `igAccountId` | (IG) ID de la cuenta de Instagram vinculada |
| `verifyToken` | string que elijas |
| `appSecret` | App Secret |

### TikTok — `TiktokCreds` *(entrante sí, saliente pendiente)*
`appKey`, `appSecret`, `accessToken`. Sirve para recibir; **el envío está stubeado**
(`packages/backend/src/channels/tiktok.ts:26`). Implementar TikTok Business API antes de
prometer respuestas salientes por TikTok.

---

## 4. Suscribir el webhook en Meta

1. App → Webhooks → agregar callback URL: `https://TU-DOMINIO/webhooks/whatsapp`
   (idem `instagram`, `messenger`).
2. Verify Token = el `verifyToken` que cargaste en la conexión.
   Meta hace `GET /webhooks/:channel?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...`
   y el backend responde el challenge si coincide.
3. Suscribir los campos de mensajes (`messages`, `messaging_postbacks`, etc.).

---

## 5. Checklist de salida en vivo

- [ ] `CHANNELS_TOKEN_KEY` seteada (prod, distinta a dev) y respaldada
- [ ] `CHANNELS_VERIFY_SIGNATURE=true` en prod
- [ ] Backend en HTTPS público
- [ ] Credenciales cargadas en `/conexiones` y `lastTestOk = true` por canal
- [ ] Webhooks suscritos en Meta (verify challenge OK)
- [ ] `CHANNELS_SIM=false` en el entorno con credenciales reales
- [ ] Prueba E2E: mandar un mensaje real → ver llegada en Inbox → responder → confirmar recepción
- [ ] (TikTok saliente) implementar o documentar como no soportado

---

## 6. Mapa de código relevante

| Pieza | Archivo |
|-------|---------|
| Interruptor sim / dispatch real | `packages/backend/src/workers/runtime.ts:41` |
| Adaptador WhatsApp (real) | `packages/backend/src/channels/whatsapp.ts:45` |
| Adaptador Meta (IG/Messenger) | `packages/backend/src/channels/meta-messaging.ts:36` |
| Adaptador TikTok (envío stub) | `packages/backend/src/channels/tiktok.ts:26` |
| Webhooks entrantes + verify | `packages/backend/src/modules/webhooks/routes.ts:50` |
| Verificación de firma | `packages/backend/src/channels/signature.ts:3` |
| CRUD conexiones (cifrado) | `packages/backend/src/channels/connections.ts` |
| Rutas /connections (admin) | `packages/backend/src/modules/connections/routes.ts` |
| Test de credenciales | `packages/backend/src/channels/test-connection.ts` |
| Config / env | `packages/backend/src/core/config.ts` |
