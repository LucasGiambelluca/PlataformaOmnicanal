# B1 — Canales multi-número + multi-proveedor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Romper "1 conexión por canal" → N conexiones (cada una con `provider`, `label`, `identityKey`, `flowId`), ruteando mensajes entrantes/salientes por número y resolviendo el flujo de bot por conexión, con WhatsApp Cloud API multi-número funcionando.

**Architecture:** `channel_connections` pasa a N filas; `conversations` gana `connectionId` y su unicidad cambia a `(channelIdentityId, connectionId)`. El webhook resuelve la conexión por `identityKey` (= `phone_number_id` en Cloud API), el outbound resuelve creds+adapter por la conexión del mensaje, y el flujo se resuelve por `connection.flowId` con fallback al default del canal. Evolution (B2) y deploy VPS (B3) quedan fuera.

**Tech Stack:** TypeScript, Fastify, Drizzle ORM, Postgres, Redis/BullMQ, Vitest, React+Vite (panel). Monorepo pnpm (`@pys/shared`, `@pys/backend`, `@pys/panel`).

**Spec:** `docs/superpowers/specs/2026-06-13-canales-multi-numero-b1-design.md`

---

## File Structure

**Shared (`packages/shared/src/`):**
- `enums.ts` — add `PROVIDERS` + `Provider`.
- `channel-creds.ts` — reshape `ConnectionStatus` (per-connection); add `ConnectionInput`.
- `types.ts` — `Conversation` gana `connectionId`.

**Backend (`packages/backend/src/`):**
- `db/schema.ts` — `providerEnum`; `channelConnections` (+provider/label/identityKey/flowId, −unique(channel)); `conversations` (+connectionId, índice nuevo).
- `drizzle/0007_*.sql` — migración (generada + backfill a mano).
- `channels/connections.ts` — reescritura: API por `id`/`identityKey`; `deriveIdentityKey`; `findByVerifyToken`.
- `channels/types.ts` — `NormalizedInbound.recipientKey`; `ChannelAdapter.recipientKeys`.
- `channels/whatsapp.ts`, `channels/meta-messaging.ts`, `channels/tiktok.ts` — llenar `recipientKey`, implementar `recipientKeys`.
- `channels/registry.ts` — `getAdapter(channel, provider)`.
- `modules/webhooks/routes.ts` — ruteo por conexión, HMAC/verify por conexión.
- `core/queue.ts` — `enqueueOutbound` con `connectionId`.
- `engine/processor.ts` — `toDto` agrega `connectionId`; `reply` encola `connectionId`.
- `workers/runtime.ts` — outbound resuelve creds por conexión + adapter por provider.
- `engine/flow/data-source.ts`, `drizzle-data-source.ts`, `flow-policy.ts` — `findActiveFlow(connectionId, channel)`.
- `modules/connections/routes.ts` — CRUD por `id`.

**Panel (`packages/panel/src/features/connections/`):**
- `connectionsApi.ts` — endpoints por `id`.
- `ConexionesPage.tsx` — lista dinámica + alta + edición.

**Tests:** `packages/backend/test/*` (vitest). Helpers existentes: `test/helpers/db.ts` (`resetDb`/`closeDb`). Fixtures: `test/fixtures/`.

---

## Notas de ejecución (leer antes de empezar)

- **Workers BullMQ leftover roban jobs de Redis** y rompen `e2e.pipeline`. Matar cualquier proceso `worker`/`tsx ... workers/main.ts` antes de correr la suite.
- El flake `e2e 'camino feliz'` es **preexistente** y load-sensitive — no es regresión de B1.
- **NO tocar `engine/processor.ts` watermark µs** (`lastBotStepAt`); el prefijo concatenado es load-bearing. Sí agregamos `connectionId` a `toDto` y al `reply` (no toca el watermark).
- **Ningún secreto en responses ni logs.** `listConnections` devuelve solo metadata; `send` ya usa string de error fijo — mantenerlo.
- Correr un test puntual: `pnpm --filter @pys/backend test -- <archivo>` (vitest). Typecheck: `pnpm -r typecheck`. Build panel: `pnpm --filter @pys/panel build`.
- Postgres+Redis arriba: `docker compose up -d`.

---

## Task 1: Shared — Provider, ConnectionStatus, Conversation.connectionId

**Files:**
- Modify: `packages/shared/src/enums.ts`
- Modify: `packages/shared/src/channel-creds.ts`
- Modify: `packages/shared/src/types.ts:19-24`

- [ ] **Step 1: Agregar `PROVIDERS` y `Provider` a enums.ts**

Al final de `packages/shared/src/enums.ts`:

```ts
export const PROVIDERS = ['cloud_api', 'evolution', 'meta', 'tiktok'] as const;
export type Provider = (typeof PROVIDERS)[number];
```

- [ ] **Step 2: Reshape `ConnectionStatus` + `ConnectionInput` en channel-creds.ts**

Reemplazar el bloque `export interface ConnectionStatus { ... }` por:

```ts
import type { Channel, Provider } from './enums.js';

export interface ConnectionStatus {
  id: string;
  channel: Channel;
  provider: Provider;
  label: string;
  identityKey: string | null;
  isActive: boolean;
  flowId: string | null;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}

export interface ConnectionInput {
  channel: Channel;
  provider: Provider;
  label: string;
  creds: ChannelCreds;
  isActive: boolean;
  flowId: string | null;
}
```

(El `import type { Channel, Provider }` va arriba del archivo; `ChannelCreds` ya está definido en este archivo.)

- [ ] **Step 3: `Conversation` gana `connectionId`**

En `packages/shared/src/types.ts`, interfaz `Conversation` (línea ~19), agregar `connectionId`:

```ts
export interface Conversation {
  id: string; contactId: string; channelIdentityId: string; connectionId: string | null; channel: Channel;
  status: ConvStatus; state: ConvState; materia: Materia | null; viabilidad: Viabilidad | null;
  followUp: FollowUp | null; assignedAgentId: string | null;
  lastMessageAt: string; createdAt: string; closedAt: string | null;
}
```

- [ ] **Step 4: Build shared + verificar que rompe lo que tiene que romper**

Run: `pnpm --filter @pys/shared build && pnpm -r typecheck`
Expected: shared compila; el typecheck del backend **falla** en `connections.ts`, `processor.ts`, `routes.ts` (consumidores del viejo `ConnectionStatus`/`Conversation`). Eso confirma que las próximas tareas tienen que tocarlos. (No commitear todavía si el monorepo no typechecka; se commitea junto con Task 2 que arregla schema, o se commitea shared solo si preferís pasos chicos — el build de shared sí pasa.)

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/enums.ts packages/shared/src/channel-creds.ts packages/shared/src/types.ts
git commit -m "feat(shared): Provider enum + ConnectionStatus por conexión + Conversation.connectionId"
```

---

## Task 2: Schema + migración 0007 (multi-conexión)

**Files:**
- Modify: `packages/backend/src/db/schema.ts:1-20` (imports + enum), `:185-195` (channelConnections), `:54-72` (conversations)
- Create: `packages/backend/drizzle/0007_*.sql` (generada) + edición a mano

- [ ] **Step 1: Importar `PROVIDERS` y declarar `providerEnum`**

En `schema.ts`, agregar `PROVIDERS` al import desde `@pys/shared` (línea 3-6) y declarar el enum junto a los otros (después de `apptStatusEnum`, línea ~20):

```ts
export const providerEnum = pgEnum('provider', PROVIDERS);
```

- [ ] **Step 2: Modificar `channelConnections`**

Reemplazar la definición (línea ~185) por:

```ts
export const channelConnections = pgTable('channel_connections', {
  id: uuid('id').defaultRandom().primaryKey(),
  channel: channelEnum('channel').notNull(),
  provider: providerEnum('provider').notNull().default('cloud_api'),
  label: text('label').notNull().default(''),
  identityKey: text('identity_key'),
  flowId: uuid('flow_id').references(() => flows.id),
  credentialsEnc: text('credentials_enc').notNull(),
  isActive: boolean('is_active').notNull().default(false),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestOk: boolean('last_test_ok'),
  lastTestError: text('last_test_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ identityIdx: uniqueIndex('chconn_identity_idx').on(t.identityKey) }));
```

(Se quita `uniqueIndex('chconn_channel_idx').on(t.channel)`.)

- [ ] **Step 3: Modificar `conversations` (agregar connectionId + cambiar índice)**

En la definición de `conversations` (línea ~54): agregar la columna después de `channelIdentityId`:

```ts
  connectionId: uuid('connection_id').references(() => channelConnections.id),
```

y reemplazar el bloque de índices (línea ~69-72) por:

```ts
}, (t) => ({
  lastMsgIdx: index('conv_last_msg_idx').on(t.lastMessageAt),
  convConnIdx: uniqueIndex('conv_chid_conn_idx').on(t.channelIdentityId, t.connectionId),
}));
```

- [ ] **Step 4: Generar la migración**

Run: `pnpm --filter @pys/backend db:generate`
Expected: crea `packages/backend/drizzle/0007_<nombre>.sql` y actualiza `drizzle/meta/_journal.json`. Revisar el SQL generado: debe crear el type `provider`, agregar columnas, dropear `chconn_channel_idx`, crear `chconn_identity_idx`, agregar `connection_id` + FK, dropear `conv_chid_channel_idx`, crear `conv_chid_conn_idx`.

- [ ] **Step 5: Agregar backfill a mano al SQL generado**

En el `0007_*.sql`, **antes** de la línea `CREATE UNIQUE INDEX "conv_chid_conn_idx" ...`, insertar (cada statement separado por `--> statement-breakpoint`):

```sql
UPDATE "channel_connections" SET "provider" = CASE "channel" WHEN 'whatsapp' THEN 'cloud_api'::"provider" WHEN 'tiktok' THEN 'tiktok'::"provider" ELSE 'meta'::"provider" END;
--> statement-breakpoint
UPDATE "channel_connections" SET "label" = "channel"::text WHERE "label" = '';
--> statement-breakpoint
UPDATE "conversations" c SET "connection_id" = (SELECT cc.id FROM "channel_connections" cc WHERE cc.channel = c.channel LIMIT 1);
--> statement-breakpoint
```

(El `identityKey` de conexiones viejas queda NULL porque está cifrado; se rellena al re-guardar la conexión desde el panel. Documentado en el spec §9.)

- [ ] **Step 6: Aplicar migración a la DB de test/dev**

Run: `docker compose up -d && pnpm --filter @pys/backend db:migrate`
Expected: `migrations applied` sin error.

- [ ] **Step 7: Typecheck**

Run: `pnpm -r typecheck`
Expected: aún falla en `connections.ts` / `routes.ts` (se arreglan después), pero `schema.ts` ya no es la causa. Confirmar que los errores restantes son los esperados (consumidores del service viejo).

- [ ] **Step 8: Commit**

```bash
git add packages/backend/src/db/schema.ts packages/backend/drizzle/
git commit -m "feat(db): channel_connections multi-conexión + conversations.connectionId (migración 0007)"
```

---

## Task 3: Service `connections.ts` (reescritura por id/identityKey)

**Files:**
- Rewrite: `packages/backend/src/channels/connections.ts`
- Rewrite: `packages/backend/test/connections.service.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Reemplazar `packages/backend/test/connections.service.test.ts` por:

```ts
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  createConnection, updateConnection, listConnections, removeConnection, recordTest,
  getConnectionById, getCredsByConnection, getConnectionByIdentityKey, deriveIdentityKey, findByVerifyToken,
} from '../src/channels/connections.js';
import { resetDb, closeDb } from './helpers/db.js';
import type { WhatsappCreds } from '@pys/shared';

const wa = (over: Partial<WhatsappCreds> = {}): WhatsappCreds => ({ phoneNumberId: '111', accessToken: 'SECRET_XYZ_9999', verifyToken: 'vt', appSecret: 'as', ...over });

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await closeDb(); });

describe('connections service (multi-conexión)', () => {
  it('createConnection deriva identityKey, cifra y lista sin secretos', async () => {
    const c = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'Previsionales', creds: wa(), isActive: true, flowId: null });
    expect(c.identityKey).toBe('111');
    expect(c.credentialsEnc).not.toContain('SECRET_XYZ_9999');
    const list = await listConnections();
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain('SECRET_XYZ_9999');
    expect(list[0]!.label).toBe('Previsionales');
  });

  it('N conexiones del mismo canal con distinto identityKey', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ phoneNumberId: '111' }), isActive: true, flowId: null });
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'B', creds: wa({ phoneNumberId: '222' }), isActive: true, flowId: null });
    expect(await listConnections()).toHaveLength(2);
  });

  it('identityKey duplicado falla (unique)', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ phoneNumberId: '111' }), isActive: true, flowId: null });
    await expect(createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'B', creds: wa({ phoneNumberId: '111' }), isActive: true, flowId: null })).rejects.toThrow();
  });

  it('getConnectionByIdentityKey + getCredsByConnection', async () => {
    const c = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ phoneNumberId: '111', accessToken: 'tok' }), isActive: true, flowId: null });
    const byKey = await getConnectionByIdentityKey('111');
    expect(byKey!.id).toBe(c.id);
    expect((await getCredsByConnection(c.id) as WhatsappCreds).accessToken).toBe('tok');
  });

  it('updateConnection re-deriva identityKey al cambiar creds y persiste flowId', async () => {
    const c = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ phoneNumberId: '111' }), isActive: false, flowId: null });
    await updateConnection(c.id, { creds: wa({ phoneNumberId: '999' }), isActive: true });
    expect((await getConnectionById(c.id))!.identityKey).toBe('999');
    await updateConnection(c.id, { flowId: null, label: 'A2' });
    expect((await getConnectionById(c.id))!.label).toBe('A2');
  });

  it('findByVerifyToken matchea por token descifrado del canal', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ verifyToken: 'mi-token' }), isActive: true, flowId: null });
    expect((await findByVerifyToken('whatsapp', 'mi-token'))).toBeTruthy();
    expect((await findByVerifyToken('whatsapp', 'otro'))).toBeUndefined();
  });

  it('recordTest persiste y removeConnection borra', async () => {
    const c = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    await recordTest(c.id, false, 'boom');
    expect((await listConnections())[0]!.lastTestError).toBe('boom');
    await removeConnection(c.id);
    expect(await listConnections()).toHaveLength(0);
  });

  it('deriveIdentityKey por canal/provider', () => {
    expect(deriveIdentityKey('whatsapp', 'cloud_api', wa({ phoneNumberId: 'p' }))).toBe('p');
    expect(deriveIdentityKey('messenger', 'meta', { pageAccessToken: 't', pageId: 'PG', verifyToken: 'v', appSecret: 's' })).toBe('PG');
  });
});
```

- [ ] **Step 2: Correr para verificar que falla**

Run: `pnpm --filter @pys/backend test -- connections.service`
Expected: FAIL (funciones nuevas no existen).

- [ ] **Step 3: Reescribir `connections.ts`**

Reemplazar `packages/backend/src/channels/connections.ts` por:

```ts
import { eq } from 'drizzle-orm';
import type { Channel, Provider, ChannelCreds, WhatsappCreds, MetaCreds, TiktokCreds, ConnectionStatus } from '@pys/shared';
import { db } from '../db/client.js';
import { channelConnections } from '../db/schema.js';
import { encryptJson, decryptJson } from '../core/crypto.js';

type Row = typeof channelConnections.$inferSelect;

export function deriveIdentityKey(channel: Channel, provider: Provider, creds: ChannelCreds): string {
  if (channel === 'whatsapp' && provider === 'cloud_api') return (creds as WhatsappCreds).phoneNumberId;
  if (channel === 'instagram' || channel === 'messenger') return (creds as MetaCreds).pageId;
  if (channel === 'tiktok') return (creds as TiktokCreds).appKey;
  throw new Error(`No se puede derivar identityKey para ${channel}/${provider} (¿Evolution? va en B2)`);
}

function toStatus(r: Row): ConnectionStatus {
  return {
    id: r.id, channel: r.channel, provider: r.provider, label: r.label, identityKey: r.identityKey,
    isActive: r.isActive, flowId: r.flowId,
    lastTestAt: r.lastTestAt?.toISOString() ?? null, lastTestOk: r.lastTestOk ?? null, lastTestError: r.lastTestError ?? null,
  };
}

export async function listConnections(): Promise<ConnectionStatus[]> {
  return (await db.select().from(channelConnections)).map(toStatus);
}

export async function getConnectionById(id: string): Promise<Row | undefined> {
  return (await db.select().from(channelConnections).where(eq(channelConnections.id, id)))[0];
}

export async function getConnectionByIdentityKey(key: string): Promise<Row | undefined> {
  return (await db.select().from(channelConnections).where(eq(channelConnections.identityKey, key)))[0];
}

export async function getCredsByConnection(id: string): Promise<ChannelCreds | null> {
  const r = await getConnectionById(id);
  if (!r) return null;
  try { return decryptJson(r.credentialsEnc) as ChannelCreds; } catch { return null; }
}

export async function findByVerifyToken(channel: Channel, token: string): Promise<Row | undefined> {
  const rows = await db.select().from(channelConnections).where(eq(channelConnections.channel, channel));
  for (const r of rows) {
    try { if ((decryptJson(r.credentialsEnc) as { verifyToken?: string }).verifyToken === token) return r; } catch { /* ignora filas corruptas */ }
  }
  return undefined;
}

export async function createConnection(input: { channel: Channel; provider: Provider; label: string; creds: ChannelCreds; isActive: boolean; flowId: string | null }): Promise<Row> {
  const identityKey = deriveIdentityKey(input.channel, input.provider, input.creds);
  const credentialsEnc = encryptJson(input.creds);
  const [row] = await db.insert(channelConnections).values({
    channel: input.channel, provider: input.provider, label: input.label,
    identityKey, credentialsEnc, isActive: input.isActive, flowId: input.flowId,
  }).returning();
  return row!;
}

export async function updateConnection(id: string, patch: { label?: string; isActive?: boolean; flowId?: string | null; creds?: ChannelCreds }): Promise<Row | undefined> {
  const existing = await getConnectionById(id);
  if (!existing) return undefined;
  const set: Partial<typeof channelConnections.$inferInsert> = { updatedAt: new Date() };
  if (patch.label !== undefined) set.label = patch.label;
  if (patch.isActive !== undefined) set.isActive = patch.isActive;
  if (patch.flowId !== undefined) set.flowId = patch.flowId;
  if (patch.creds !== undefined) {
    set.credentialsEnc = encryptJson(patch.creds);
    set.identityKey = deriveIdentityKey(existing.channel, existing.provider, patch.creds);
  }
  const [row] = await db.update(channelConnections).set(set).where(eq(channelConnections.id, id)).returning();
  return row;
}

export async function recordTest(id: string, ok: boolean, error: string | null): Promise<void> {
  await db.update(channelConnections).set({ lastTestAt: new Date(), lastTestOk: ok, lastTestError: error }).where(eq(channelConnections.id, id));
}

export async function removeConnection(id: string): Promise<void> {
  await db.delete(channelConnections).where(eq(channelConnections.id, id));
}
```

- [ ] **Step 4: Correr el test**

Run: `pnpm --filter @pys/backend test -- connections.service`
Expected: PASS. (Otros archivos que importan `getCreds`/`getActiveCreds`/`saveConnection` aún no compilan — se arreglan en Tasks 6/7/9.)

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/channels/connections.ts packages/backend/test/connections.service.test.ts
git commit -m "feat(channels): service de conexiones por id/identityKey (multi-conexión)"
```

---

## Task 4: Adapters — `recipientKey` + `recipientKeys`

**Files:**
- Modify: `packages/backend/src/channels/types.ts`
- Modify: `packages/backend/src/channels/whatsapp.ts`
- Modify: `packages/backend/src/channels/meta-messaging.ts`
- Modify: `packages/backend/src/channels/tiktok.ts`
- Create: `packages/backend/test/adapters.recipient.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `packages/backend/test/adapters.recipient.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { whatsappAdapter } from '../src/channels/whatsapp.js';
import { messengerAdapter } from '../src/channels/messenger.js';

const waBody = {
  entry: [{ changes: [{ value: {
    metadata: { phone_number_id: 'PNID_1' },
    contacts: [{ profile: { name: 'Ana' }, wa_id: '549110001' }],
    messages: [{ from: '549110001', id: 'wamid.1', timestamp: '1780000000', type: 'text', text: { body: 'hola' } }],
  } }] }],
};

describe('adapters: recipientKey / recipientKeys', () => {
  it('whatsapp parseWebhook setea recipientKey = phone_number_id', () => {
    const inb = whatsappAdapter.parseWebhook({ body: waBody, headers: {} });
    expect(inb[0]!.recipientKey).toBe('PNID_1');
  });
  it('whatsapp recipientKeys lista los phone_number_id del payload', () => {
    expect(whatsappAdapter.recipientKeys({ body: waBody, headers: {} })).toEqual(['PNID_1']);
  });
  it('meta parseWebhook setea recipientKey = entry.id (pageId) y recipientKeys lo lista', () => {
    const metaBody = { entry: [{ id: 'PAGE_9', messaging: [{ sender: { id: 'u1' }, timestamp: 1, message: { mid: 'm1', text: 'hi' } }] }] };
    const inb = messengerAdapter.parseWebhook({ body: metaBody, headers: {} });
    expect(inb[0]!.recipientKey).toBe('PAGE_9');
    expect(messengerAdapter.recipientKeys({ body: metaBody, headers: {} })).toEqual(['PAGE_9']);
  });
});
```

- [ ] **Step 2: Correr para verificar que falla**

Run: `pnpm --filter @pys/backend test -- adapters.recipient`
Expected: FAIL (`recipientKey`/`recipientKeys` no existen).

- [ ] **Step 3: Agregar campo + método a `types.ts`**

En `packages/backend/src/channels/types.ts`: agregar `recipientKey` a `NormalizedInbound` y `recipientKeys` a `ChannelAdapter`:

```ts
export interface NormalizedInbound {
  channel: Channel;
  recipientKey: string;
  externalUserId: string;
  handle: string | null;
  providerMessageId: string;
  timestamp: number;
  type: MsgType;
  text: string | null;
  mediaUrl: string | null;
}
```

y en `ChannelAdapter`, agregar:

```ts
  recipientKeys(req: WebhookReq): string[];
```

- [ ] **Step 4: WhatsApp adapter — llenar `recipientKey` + `recipientKeys`**

En `whatsapp.ts`: extender la interfaz `WaValue` con `metadata` y `WaBody` ya la usa. Cambiar:

```ts
interface WaValue { metadata?: { phone_number_id?: string }; contacts?: { profile?: { name?: string }; wa_id: string }[]; messages?: WaMessage[] }
```

En `parseWebhook`, dentro del loop de `change`, capturar el id y setearlo en cada inbound:

```ts
      for (const change of entry.changes ?? []) {
        const value = change.value;
        const recipientKey = value?.metadata?.phone_number_id ?? '';
        const nameByWaId = new Map((value?.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? null]));
        for (const m of value?.messages ?? []) {
          const type = TYPE_MAP[m.type] ?? 'text';
          const text = m.text?.body ?? m.image?.caption ?? m.document?.caption ?? null;
          const mediaId = m.image?.id ?? m.audio?.id ?? m.document?.id ?? null;
          out.push({
            channel: 'whatsapp', recipientKey, externalUserId: m.from, handle: nameByWaId.get(m.from) ?? null,
            providerMessageId: m.id, timestamp: Number(m.timestamp) * 1000, type,
            text, mediaUrl: mediaId,
          });
        }
      }
```

Agregar el método `recipientKeys` al objeto `whatsappAdapter` (antes de `send`):

```ts
  recipientKeys(req: WebhookReq): string[] {
    const body = req.body as WaBody;
    const keys = new Set<string>();
    for (const entry of body.entry ?? [])
      for (const change of entry.changes ?? [])
        if (change.value?.metadata?.phone_number_id) keys.add(change.value.metadata.phone_number_id);
    return [...keys];
  },
```

- [ ] **Step 5: Meta adapter — `recipientKey = entry.id` + `recipientKeys`**

En `meta-messaging.ts`: extender `MetaBody` con `id` en entry:

```ts
interface MetaBody { entry?: { id?: string; messaging?: MetaMsg[] }[] }
```

En `parseWebhook`, usar `entry.id` como recipientKey:

```ts
      for (const entry of body.entry ?? []) {
        const recipientKey = entry.id ?? '';
        for (const m of entry.messaging ?? []) {
          if (!m.message) continue;
          const att = m.message.attachments?.[0];
          const type = att ? (att.type === 'image' ? 'image' : att.type === 'audio' ? 'audio' : 'file') : 'text';
          out.push({
            channel, recipientKey, externalUserId: m.sender.id, handle: null, providerMessageId: m.message.mid,
            timestamp: m.timestamp, type, text: m.message.text ?? null, mediaUrl: att?.payload?.url ?? null,
          });
        }
      }
```

Agregar `recipientKeys` al objeto que devuelve `makeMetaAdapter` (antes de `send`):

```ts
    recipientKeys(req: WebhookReq): string[] {
      const body = req.body as MetaBody;
      const keys = new Set<string>();
      for (const entry of body.entry ?? []) if (entry.id) keys.add(entry.id);
      return [...keys];
    },
```

- [ ] **Step 6: TikTok adapter — `recipientKey` vacío + `recipientKeys` vacío**

En `tiktok.ts`: en el inbound que arma `parseWebhook`, agregar `recipientKey: ''` al objeto. Agregar el método:

```ts
  recipientKeys(_req: WebhookReq): string[] { return []; },
```

(TikTok es single-conexión; el ruteo cae al fallback de "única conexión activa del canal" en Task 6.)

- [ ] **Step 7: Correr el test**

Run: `pnpm --filter @pys/backend test -- adapters.recipient`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add packages/backend/src/channels/types.ts packages/backend/src/channels/whatsapp.ts packages/backend/src/channels/meta-messaging.ts packages/backend/src/channels/tiktok.ts packages/backend/test/adapters.recipient.test.ts
git commit -m "feat(channels): recipientKey por mensaje + recipientKeys() por adapter"
```

---

## Task 5: Registry — `getAdapter(channel, provider)`

**Files:**
- Modify: `packages/backend/src/channels/registry.ts`
- Create: `packages/backend/test/registry.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `packages/backend/test/registry.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { getAdapter } from '../src/channels/registry.js';

describe('getAdapter(channel, provider)', () => {
  it('whatsapp + cloud_api → adapter whatsapp', () => {
    expect(getAdapter('whatsapp', 'cloud_api').channel).toBe('whatsapp');
  });
  it('messenger → adapter messenger (provider meta)', () => {
    expect(getAdapter('messenger', 'meta').channel).toBe('messenger');
  });
  it('whatsapp + evolution lanza (B2)', () => {
    expect(() => getAdapter('whatsapp', 'evolution')).toThrow(/B2/);
  });
});
```

- [ ] **Step 2: Correr para verificar que falla**

Run: `pnpm --filter @pys/backend test -- registry`
Expected: FAIL (`getAdapter` toma 1 argumento).

- [ ] **Step 3: Reescribir `registry.ts`**

```ts
import type { Channel, Provider } from '@pys/shared';
import type { ChannelAdapter } from './types.js';
import { whatsappAdapter } from './whatsapp.js';
import { messengerAdapter } from './messenger.js';
import { instagramAdapter } from './instagram.js';
import { tiktokAdapter } from './tiktok.js';

const BY_CHANNEL: Record<Channel, ChannelAdapter> = {
  whatsapp: whatsappAdapter,
  messenger: messengerAdapter,
  instagram: instagramAdapter,
  tiktok: tiktokAdapter,
};

/** Resuelve el adapter por canal+proveedor. Evolution (WhatsApp) se integra en B2. */
export function getAdapter(channel: Channel, provider: Provider): ChannelAdapter {
  if (channel === 'whatsapp' && provider === 'evolution') {
    throw new Error('Provider evolution disponible en B2');
  }
  return BY_CHANNEL[channel];
}
```

- [ ] **Step 4: Correr el test**

Run: `pnpm --filter @pys/backend test -- registry`
Expected: PASS. (Los callers de `getAdapter(channel)` en `webhooks/routes.ts` y `workers/runtime.ts` quedan rotos hasta Tasks 6/7.)

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/channels/registry.ts packages/backend/test/registry.test.ts
git commit -m "feat(channels): getAdapter(channel, provider) con guard de evolution"
```

---

## Task 6: Webhook routing por conexión

**Files:**
- Modify: `packages/backend/src/modules/webhooks/routes.ts`
- Modify: `packages/backend/test/webhooks.routes.test.ts`
- Modify: `packages/backend/test/fixtures/whatsapp.json` (agregar metadata)

- [ ] **Step 1: Agregar `metadata.phone_number_id` al fixture**

En `test/fixtures/whatsapp.json`, dentro de `value`, agregar al principio del objeto:

```json
"metadata": { "display_phone_number": "549110000000", "phone_number_id": "PNID_FIX" },
```

- [ ] **Step 2: Actualizar/escribir tests del webhook (fallan)**

Reemplazar `packages/backend/test/webhooks.routes.test.ts` por:

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations, messages, channelIdentities } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { createConnection } from '../src/channels/connections.js';
import type { WhatsappCreds } from '@pys/shared';
import waFixture from './fixtures/whatsapp.json';

const wa = (over: Partial<WhatsappCreds> = {}): WhatsappCreds => ({ phoneNumberId: 'PNID_FIX', accessToken: 't', verifyToken: 'mi-token', appSecret: 's', ...over });

async function clearDedup() {
  const keys = await redis.keys('dedup:*');
  if (keys.length) await redis.del(...keys);
}

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await clearDedup(); });

describe('POST /webhooks/:channel (ruteo por conexión)', () => {
  it('mensaje a número con conexión activa → crea conversación con connectionId', async () => {
    const conn = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    const res = await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(res.statusCode).toBe(200);
    const convs = await db.select().from(conversations);
    expect(convs).toHaveLength(1);
    expect(convs[0]!.connectionId).toBe(conn.id);
    expect(await db.select().from(messages)).toHaveLength(1);
  });

  it('mensaje a número SIN conexión (identityKey no matchea) → descarta, 0 conversaciones', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'Otro', creds: wa({ phoneNumberId: 'OTRO' }), isActive: true, flowId: null });
    const res = await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(res.statusCode).toBe(200);
    expect(await db.select().from(conversations)).toHaveLength(0);
    expect(await db.select().from(messages)).toHaveLength(0);
  });

  it('mensaje a número con conexión INACTIVA → descarta', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: false, flowId: null });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(await db.select().from(conversations)).toHaveLength(0);
  });

  it('GET verify usa el verify token de alguna conexión del canal', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ verifyToken: 'mi-token' }), isActive: true, flowId: null });
    const ok = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=mi-token&hub.challenge=ABC' });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe('ABC');
    const bad = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=ABC' });
    expect(bad.statusCode).toBe(403);
  });

  it('dedup: el mismo providerMessageId dos veces = un solo mensaje', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(await db.select().from(messages)).toHaveLength(1);
  });
});
```

- [ ] **Step 3: Correr para verificar que falla**

Run: `pnpm --filter @pys/backend test -- webhooks.routes`
Expected: FAIL (ruteo viejo no setea `connectionId` ni descarta).

- [ ] **Step 4: Reescribir `modules/webhooks/routes.ts`**

Reemplazar el archivo por:

```ts
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { CHANNELS, type Channel } from '@pys/shared';
import { db } from '../../db/client.js';
import { contacts, channelIdentities, conversations, messages, channelConnections } from '../../db/schema.js';
import { redis } from '../../core/redis.js';
import { bus } from '../../core/events.js';
import { config } from '../../core/config.js';
import { getAdapter } from '../../channels/registry.js';
import { getConnectionByIdentityKey, findByVerifyToken, getCredsByConnection } from '../../channels/connections.js';
import { verifyMetaSignature } from '../../channels/signature.js';
import type { NormalizedInbound } from '../../channels/types.js';
import { scheduleFlush } from '../../core/queue.js';
import { cancelStale } from '../../engine/scheduler.js';

declare module 'fastify' { interface FastifyRequest { rawBody?: Buffer } }

function isChannel(s: string): s is Channel { return (CHANNELS as readonly string[]).includes(s); }

type ConnRow = typeof channelConnections.$inferSelect;

/** Resuelve la conexión receptora. Por identityKey (multi-número); si el canal no trae
 *  recipientKey (TikTok), cae a la única conexión activa del canal. */
async function resolveConnection(channel: Channel, recipientKey: string): Promise<ConnRow | undefined> {
  if (recipientKey) {
    const byKey = await getConnectionByIdentityKey(recipientKey);
    return byKey && byKey.channel === channel ? byKey : undefined;
  }
  const active = await db.select().from(channelConnections)
    .where(and(eq(channelConnections.channel, channel), eq(channelConnections.isActive, true)));
  return active.length === 1 ? active[0] : undefined;
}

async function resolveConversation(inb: NormalizedInbound, connectionId: string) {
  let ci = (await db.select().from(channelIdentities)
    .where(and(eq(channelIdentities.channel, inb.channel), eq(channelIdentities.externalId, inb.externalUserId))))[0];
  if (!ci) {
    const [c] = await db.insert(contacts).values({ displayName: inb.handle ?? inb.externalUserId }).returning();
    ci = (await db.insert(channelIdentities).values({ contactId: c!.id, channel: inb.channel, externalId: inb.externalUserId, handle: inb.handle }).onConflictDoNothing().returning())[0];
    if (!ci) {
      ci = (await db.select().from(channelIdentities)
        .where(and(eq(channelIdentities.channel, inb.channel), eq(channelIdentities.externalId, inb.externalUserId))))[0];
    }
  }
  let conv = (await db.select().from(conversations)
    .where(and(eq(conversations.channelIdentityId, ci!.id), eq(conversations.connectionId, connectionId))))[0];
  if (!conv) {
    conv = (await db.insert(conversations).values({ contactId: ci!.contactId, channelIdentityId: ci!.id, connectionId, channel: inb.channel, status: 'bot', state: 'nuevo' }).onConflictDoNothing().returning())[0];
    if (!conv) {
      conv = (await db.select().from(conversations)
        .where(and(eq(conversations.channelIdentityId, ci!.id), eq(conversations.connectionId, connectionId))))[0];
    }
  }
  return conv!;
}

export async function webhookRoutes(app: FastifyInstance) {
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    (req as FastifyRequest).rawBody = body as Buffer;
    try { done(null, (body as Buffer).length ? JSON.parse((body as Buffer).toString('utf8')) : {}); }
    catch (e) { done(e as Error, undefined); }
  });

  app.get('/webhooks/:channel', async (req, reply) => {
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) return reply.code(404).send({ error: 'canal inválido' });
    const q = req.query as Record<string, string | undefined>;
    if (channel === 'tiktok') return reply.code(200).send(q['challenge'] ?? '');
    const token = q['hub.verify_token'];
    const matched = token ? await findByVerifyToken(channel, token) : undefined;
    const expectedFallback = config.metaVerifyToken;
    if (q['hub.mode'] === 'subscribe' && (matched || token === expectedFallback)) {
      return reply.code(200).send(q['hub.challenge'] ?? '');
    }
    return reply.code(403).send({ error: 'verify falló' });
  });

  app.post('/webhooks/:channel', async (req, reply) => {
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) return reply.code(404).send({ error: 'canal inválido' });
    const adapter = getAdapter(channel, channel === 'whatsapp' ? 'cloud_api' : channel === 'tiktok' ? 'tiktok' : 'meta');

    if (config.channelsVerifySignature && channel !== 'tiktok') {
      const [recipientKey] = adapter.recipientKeys({ body: req.body, headers: req.headers as Record<string, string | undefined> });
      const conn = recipientKey ? await getConnectionByIdentityKey(recipientKey) : undefined;
      const creds = conn ? (await getCredsByConnection(conn.id) as { appSecret?: string } | null) : null;
      const secret = creds?.appSecret ?? config.metaAppSecret;
      const ok = verifyMetaSignature(req.rawBody ?? Buffer.alloc(0), req.headers['x-hub-signature-256'] as string | undefined, secret);
      if (!ok) return reply.code(401).send({ error: 'firma inválida' });
    }

    const inbound = adapter.parseWebhook({ body: req.body, headers: req.headers as Record<string, string | undefined> });
    for (const inb of inbound) {
      const conn = await resolveConnection(channel, inb.recipientKey);
      if (!conn || !conn.isActive) {
        req.log.info({ channel, recipientKey: inb.recipientKey }, 'webhook descartado: sin conexión activa para el número receptor');
        continue;
      }
      const dedupKey = `dedup:${inb.channel}:${inb.providerMessageId}`;
      const fresh = await redis.set(dedupKey, '1', 'EX', 86400, 'NX');
      if (fresh === null) continue;
      try {
        const conv = await resolveConversation(inb, conn.id);
        const [m] = await db.insert(messages).values({
          conversationId: conv.id, direction: 'inbound', type: inb.type, body: inb.text ?? '',
          mediaUrl: inb.mediaUrl, externalId: inb.providerMessageId, status: 'received',
        }).onConflictDoNothing().returning();
        if (!m) continue;
        await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conv.id));
        bus.publish({ type: 'message:new', conversationId: conv.id, message: m as never });
        await cancelStale(conv.id);
        if (conv.status === 'bot') await scheduleFlush(conv.id);
      } catch (err) {
        await redis.del(dedupKey).catch(() => {});
        req.log.error(err);
      }
    }
    return reply.code(200).send({ ok: true });
  });
}
```

- [ ] **Step 5: Correr el test**

Run: `pnpm --filter @pys/backend test -- webhooks.routes`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/webhooks/routes.ts packages/backend/test/webhooks.routes.test.ts packages/backend/test/fixtures/whatsapp.json
git commit -m "feat(webhooks): ruteo por conexión (identityKey), descarte+log y verify/HMAC por conexión"
```

---

## Task 7: Outbound por conexión (cola + processor + worker)

**Files:**
- Modify: `packages/backend/src/core/queue.ts:17` (firma `enqueueOutbound`)
- Modify: `packages/backend/src/engine/processor.ts` (`toDto` + `reply`)
- Modify: `packages/backend/src/workers/runtime.ts` (outbound)
- Create: `packages/backend/test/outbound.routing.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `packages/backend/test/outbound.routing.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { resetDb, closeDb } from './helpers/db.js';
import { db } from '../src/db/client.js';
import { messages, conversations, contacts, channelIdentities } from '../src/db/schema.js';
import { createConnection } from '../src/channels/connections.js';
import type { WhatsappCreds } from '@pys/shared';

const wa = (over: Partial<WhatsappCreds> = {}): WhatsappCreds => ({ phoneNumberId: 'P1', accessToken: 'tok-de-la-conn', verifyToken: 'v', appSecret: 's', ...over });

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await closeDb(); });

describe('outbound resuelve creds por conexión', () => {
  it('runOutbound usa las creds de la conexión del mensaje', async () => {
    const conn = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    const [c] = await db.insert(contacts).values({ displayName: 'X' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: '549110001' }).returning();
    const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, connectionId: conn.id, channel: 'whatsapp', status: 'bot', state: 'nuevo' }).returning();
    const [m] = await db.insert(messages).values({ conversationId: conv!.id, direction: 'outbound_bot', type: 'text', body: 'hola', status: 'sent' }).returning();

    // Spy del adapter: capturamos las creds con las que se llama send.
    const reg = await import('../src/channels/registry.js');
    let received: unknown = null;
    vi.spyOn(reg, 'getAdapter').mockReturnValue({
      channel: 'whatsapp', verify: () => ({ ok: true }), parseWebhook: () => [], recipientKeys: () => [],
      send: async (_msg, creds) => { received = creds; return { ok: true, providerMessageId: 'x1' }; },
    });

    const { runOutbound } = await import('../src/workers/runtime.js');
    await runOutbound({ messageId: m!.id, connectionId: conn.id, channel: 'whatsapp', externalUserId: '549110001', text: 'hola' });

    expect((received as WhatsappCreds).accessToken).toBe('tok-de-la-conn');
    const [upd] = await db.select().from(messages).where((await import('drizzle-orm')).eq(messages.id, m!.id));
    expect(upd!.status).toBe('delivered');
    vi.restoreAllMocks();
  });
});
```

> Nota: este test requiere extraer la lógica del worker outbound a una función `runOutbound(data)` exportada (paso 4), para poder testearla sin levantar BullMQ.

- [ ] **Step 2: Correr para verificar que falla**

Run: `pnpm --filter @pys/backend test -- outbound.routing`
Expected: FAIL (`runOutbound` no existe; `enqueueOutbound` sin `connectionId`).

- [ ] **Step 3: `enqueueOutbound` acepta `connectionId`**

En `packages/backend/src/core/queue.ts` línea 17, cambiar la firma:

```ts
export async function enqueueOutbound(data: { messageId: string; connectionId: string | null; channel: string; externalUserId: string; text: string }): Promise<void> {
```

(El cuerpo que hace `queue.add(...)` no cambia: pasa `data` tal cual.)

- [ ] **Step 4: `processor.ts` — `toDto` agrega `connectionId`; `reply` encola `connectionId`**

En `engine/processor.ts`, en `toDto` agregar `connectionId`:

```ts
function toDto(c: typeof conversations.$inferSelect): ConvDTO {
  return {
    id: c.id, contactId: c.contactId, channelIdentityId: c.channelIdentityId, connectionId: c.connectionId, channel: c.channel,
    status: c.status, state: c.state, materia: c.materia, viabilidad: c.viabilidad, followUp: c.followUp,
    assignedAgentId: c.assignedAgentId, lastMessageAt: c.lastMessageAt.toISOString(),
    createdAt: c.createdAt.toISOString(), closedAt: c.closedAt?.toISOString() ?? null,
  };
}
```

En el case `'reply'`, pasar `connectionId: conv.connectionId` al `enqueueOutbound`:

```ts
        await enqueueOutbound({ messageId: out!.id, connectionId: conv.connectionId, channel: conv.channel, externalUserId: ci!.externalId, text: a.text });
```

- [ ] **Step 5: `runtime.ts` — extraer `runOutbound` y resolver creds+adapter por conexión**

En `workers/runtime.ts`: cambiar el import de `getActiveCreds` por `getCredsByConnection`/`getConnectionById`, y agregar la función exportada + usarla en el Worker:

```ts
import { getConnectionById, getCredsByConnection } from '../channels/connections.js';
import type { Channel, Provider } from '@pys/shared';
```

(quitar `import { getActiveCreds } from '../channels/connections.js';`)

Agregar antes de `startWorkers`:

```ts
export interface OutboundJob { messageId: string; connectionId: string | null; channel: Channel; externalUserId: string; text: string }

export async function runOutbound(data: OutboundJob): Promise<void> {
  const { messageId, connectionId, channel, externalUserId, text } = data;
  const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!m || m.status === 'delivered' || m.status === 'read') return;

  let provider: Provider = channel === 'whatsapp' ? 'cloud_api' : channel === 'tiktok' ? 'tiktok' : 'meta';
  let creds = undefined;
  if (!config.channelsSim && connectionId) {
    const conn = await getConnectionById(connectionId);
    if (conn && conn.isActive) {
      provider = conn.provider;
      creds = (await getCredsByConnection(connectionId)) ?? undefined;
    }
  }
  const res = await getAdapter(channel, provider).send({ channel, externalUserId, text }, creds);
  if (!res.ok) throw new Error(res.error ?? 'send failed');
  await db.update(messages).set({ status: 'delivered', externalId: res.providerMessageId }).where(eq(messages.id, messageId));
  const [upd] = await db.select().from(messages).where(eq(messages.id, messageId));
  bus.publish({ type: 'message:new', conversationId: m.conversationId, message: upd as never });
}
```

y reemplazar el cuerpo del Worker `outbound` por:

```ts
  const outbound = new Worker('outbound', async (job) => {
    await runOutbound(job.data as OutboundJob);
  }, { connection: bullConnection });
```

- [ ] **Step 6: Correr el test**

Run: `pnpm --filter @pys/backend test -- outbound.routing`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/backend/src/core/queue.ts packages/backend/src/engine/processor.ts packages/backend/src/workers/runtime.ts packages/backend/test/outbound.routing.test.ts
git commit -m "feat(outbound): resolver creds+adapter por conexión del mensaje (runOutbound)"
```

---

## Task 8: Resolución de flujo por conexión

**Files:**
- Modify: `packages/backend/src/engine/flow/data-source.ts`
- Modify: `packages/backend/src/engine/flow/drizzle-data-source.ts`
- Modify: `packages/backend/src/engine/flow/flow-policy.ts:22`
- Create: `packages/backend/test/flow-resolution.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `packages/backend/test/flow-resolution.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { InMemoryFlowDataSource } from '../src/engine/flow/data-source.js';
import type { FlowDefinition } from '@pys/shared';

const mkFlow = (over: Partial<FlowDefinition>): FlowDefinition => ({
  id: 'f', name: 'n', trigger: { channel: 'whatsapp', type: 'channel' }, isActive: true, isDefault: false,
  nodes: [], edges: [], version: 1, ...over,
});

describe('findActiveFlow(connectionId, channel, flowId?)', () => {
  it('usa el flowId de la conexión si está activo', async () => {
    const ds = new InMemoryFlowDataSource([mkFlow({ id: 'asignado' }), mkFlow({ id: 'def', isActive: false, isDefault: true })]);
    const f = await ds.findActiveFlow('conn1', 'whatsapp', 'asignado');
    expect(f!.id).toBe('asignado');
  });
  it('cae al default si flowId es null', async () => {
    const ds = new InMemoryFlowDataSource([mkFlow({ id: 'def', isActive: true, isDefault: true })]);
    const f = await ds.findActiveFlow('conn1', 'whatsapp', null);
    expect(f!.id).toBe('def');
  });
  it('cae al default si el flowId apunta a un flujo inexistente/inactivo', async () => {
    const ds = new InMemoryFlowDataSource([mkFlow({ id: 'def', isActive: true, isDefault: true })]);
    const f = await ds.findActiveFlow('conn1', 'whatsapp', 'borrado');
    expect(f!.id).toBe('def');
  });
});
```

- [ ] **Step 2: Correr para verificar que falla**

Run: `pnpm --filter @pys/backend test -- flow-resolution`
Expected: FAIL (`findActiveFlow` toma 1 argumento).

- [ ] **Step 3: Cambiar la interfaz `FlowDataSource` + `InMemoryFlowDataSource`**

En `engine/flow/data-source.ts`: cambiar la firma de la interfaz y la implementación in-memory:

```ts
export interface FlowDataSource {
  /** Flujo del número: si la conexión tiene flowId activo lo usa; si no, cae al default del canal (o isDefault global). */
  findActiveFlow(connectionId: string | null, channel: Channel, flowId: string | null): Promise<FlowDefinition | null>;
  getOrCreateExecution(conversationId: string, flowId: string): Promise<ExecutionState>;
  saveExecution(conversationId: string, state: ExecutionState): Promise<void>;
}
```

```ts
  async findActiveFlow(_connectionId: string | null, channel: Channel, flowId: string | null): Promise<FlowDefinition | null> {
    if (flowId) {
      const assigned = this.flows.find((f) => f.id === flowId && f.isActive);
      if (assigned) return assigned;
    }
    const byChannel = this.flows.find((f) => f.isActive && f.trigger.channel === channel);
    if (byChannel) return byChannel;
    return this.flows.find((f) => f.isDefault) ?? null;
  }
```

- [ ] **Step 4: `DrizzleFlowDataSource.findActiveFlow`**

En `engine/flow/drizzle-data-source.ts`, reemplazar `findActiveFlow`:

```ts
  async findActiveFlow(_connectionId: string | null, channel: Channel, flowId: string | null): Promise<FlowDefinition | null> {
    if (flowId) {
      const [assigned] = await db.select().from(flows).where(and(eq(flows.id, flowId), eq(flows.isActive, true)));
      if (assigned) return toFlowDef(assigned);
    }
    const active = await db.select().from(flows).where(eq(flows.isActive, true));
    const byChannel = active.find((f) => (f.trigger as FlowDefinition['trigger']).channel === channel);
    if (byChannel) return toFlowDef(byChannel);
    const [def] = await db.select().from(flows).where(eq(flows.isDefault, true));
    return def ? toFlowDef(def) : null;
  }
```

(`and` ya está importado en este archivo.)

- [ ] **Step 5: `flow-policy.ts` pasa connectionId+flowId de la conexión**

En `engine/flow/flow-policy.ts`, la función `decide` debe resolver el `flowId` de la conexión. Como `PolicyContext.conversation` ahora trae `connectionId`, cargamos la conexión para su `flowId`. Cambiar el import y el comienzo de `decide`:

```ts
import { getConnectionById } from '../../channels/connections.js';
```

```ts
    async decide(ctx: PolicyContext): Promise<PolicyDecision> {
      const connId = ctx.conversation.connectionId;
      const conn = connId ? await getConnectionById(connId) : undefined;
      const flow = await dataSource.findActiveFlow(connId, ctx.conversation.channel, conn?.flowId ?? null);
      if (!flow) return { actions: [] };
      // ...resto igual
```

- [ ] **Step 6: Correr el test + typecheck**

Run: `pnpm --filter @pys/backend test -- flow-resolution && pnpm -r typecheck`
Expected: test PASS. El typecheck puede aún fallar en `modules/connections/routes.ts` (Task 9) y panel (Task 10) — confirmar que esos son los únicos errores restantes.

- [ ] **Step 7: Commit**

```bash
git add packages/backend/src/engine/flow/data-source.ts packages/backend/src/engine/flow/drizzle-data-source.ts packages/backend/src/engine/flow/flow-policy.ts packages/backend/test/flow-resolution.test.ts
git commit -m "feat(flow): resolver flujo por conexión (connection.flowId → default del canal)"
```

---

## Task 9: API `modules/connections/` (CRUD por id)

**Files:**
- Rewrite: `packages/backend/src/modules/connections/routes.ts`
- Rewrite: `packages/backend/test/connections.routes.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Reemplazar `packages/backend/test/connections.routes.test.ts` por:

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { loginAsAdmin } from './helpers/auth.js';

let app: FastifyInstance;
let cookie: string;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); cookie = await loginAsAdmin(app); });

const waBody = { channel: 'whatsapp', provider: 'cloud_api', label: 'Previsionales', isActive: true, flowId: null,
  creds: { phoneNumberId: 'PN1', accessToken: 'SECRET_TOK', verifyToken: 'v', appSecret: 's' } };

describe('connections API (CRUD por id)', () => {
  it('POST crea, GET lista sin secretos, DELETE borra', async () => {
    const create = await app.inject({ method: 'POST', url: '/connections', headers: { cookie }, payload: waBody });
    expect(create.statusCode).toBe(200);
    const created = create.json();
    expect(created.label).toBe('Previsionales');
    expect(JSON.stringify(created)).not.toContain('SECRET_TOK');

    const list = await app.inject({ method: 'GET', url: '/connections', headers: { cookie } });
    expect(list.json()).toHaveLength(1);
    expect(JSON.stringify(list.json())).not.toContain('SECRET_TOK');

    const del = await app.inject({ method: 'DELETE', url: `/connections/${created.id}`, headers: { cookie } });
    expect(del.statusCode).toBe(204);
    const list2 = await app.inject({ method: 'GET', url: '/connections', headers: { cookie } });
    expect(list2.json()).toHaveLength(0);
  });

  it('PUT edita label/isActive/flowId', async () => {
    const created = (await app.inject({ method: 'POST', url: '/connections', headers: { cookie }, payload: waBody })).json();
    const put = await app.inject({ method: 'PUT', url: `/connections/${created.id}`, headers: { cookie }, payload: { label: 'Laboral', isActive: false } });
    expect(put.statusCode).toBe(200);
    expect(put.json().label).toBe('Laboral');
    expect(put.json().isActive).toBe(false);
  });

  it('sin login → 401/403', async () => {
    const res = await app.inject({ method: 'GET', url: '/connections' });
    expect([401, 403]).toContain(res.statusCode);
  });
});
```

> Si no existe `test/helpers/auth.ts` con `loginAsAdmin`, revisar cómo otros tests de rutas autenticadas obtienen la cookie (buscar en `test/` un patrón de login del seed `admin@pys.com`/`prats1234`) y replicarlo inline. Reusar el patrón existente, no inventar uno nuevo.

- [ ] **Step 2: Correr para verificar que falla**

Run: `pnpm --filter @pys/backend test -- connections.routes`
Expected: FAIL (rutas por `:channel`, no por `id`).

- [ ] **Step 3: Reescribir `modules/connections/routes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PROVIDERS, CHANNELS } from '@pys/shared';
import { requireCan } from '../../core/auth/middleware.js';
import { BadRequest } from '../../core/errors.js';
import { listConnections, createConnection, updateConnection, removeConnection, recordTest, getConnectionById, getCredsByConnection } from '../../channels/connections.js';
import { testConnection } from '../../channels/test-connection.js';

const whatsappCreds = z.object({ phoneNumberId: z.string().min(1), accessToken: z.string().min(1), verifyToken: z.string().min(1), appSecret: z.string().min(1) });
const metaCreds = z.object({ pageAccessToken: z.string().min(1), pageId: z.string().min(1), igAccountId: z.string().optional(), verifyToken: z.string().min(1), appSecret: z.string().min(1) });
const tiktokCreds = z.object({ appKey: z.string().min(1), appSecret: z.string().min(1), accessToken: z.string().min(1) });

function credsSchema(channel: string) {
  if (channel === 'whatsapp') return whatsappCreds;
  if (channel === 'instagram' || channel === 'messenger') return metaCreds;
  if (channel === 'tiktok') return tiktokCreds;
  throw BadRequest('canal inválido');
}

export async function connectionsRoutes(app: FastifyInstance) {
  app.get('/connections', async (req) => {
    requireCan(req, 'config:global');
    return listConnections();
  });

  app.post('/connections', async (req) => {
    requireCan(req, 'config:global');
    const base = z.object({
      channel: z.enum(CHANNELS), provider: z.enum(PROVIDERS), label: z.string().min(1),
      isActive: z.boolean().default(false), flowId: z.string().uuid().nullable().default(null),
      creds: z.record(z.string()),
    }).parse(req.body);
    const creds = credsSchema(base.channel).parse(base.creds);
    const row = await createConnection({ channel: base.channel, provider: base.provider, label: base.label, creds, isActive: base.isActive, flowId: base.flowId });
    const t = await testConnection(base.channel, creds);
    await recordTest(row.id, t.ok, t.error ?? null);
    return (await listConnections()).find((s) => s.id === row.id);
  });

  app.put('/connections/:id', async (req) => {
    requireCan(req, 'config:global');
    const { id } = req.params as { id: string };
    const existing = await getConnectionById(id);
    if (!existing) throw BadRequest('conexión inexistente');
    const body = z.object({
      label: z.string().min(1).optional(), isActive: z.boolean().optional(),
      flowId: z.string().uuid().nullable().optional(), creds: z.record(z.string()).optional(),
    }).parse(req.body);
    const parsedCreds = body.creds ? credsSchema(existing.channel).parse(body.creds) : undefined;
    await updateConnection(id, { label: body.label, isActive: body.isActive, flowId: body.flowId, creds: parsedCreds });
    if (parsedCreds) {
      const t = await testConnection(existing.channel, parsedCreds);
      await recordTest(id, t.ok, t.error ?? null);
    }
    return (await listConnections()).find((s) => s.id === id);
  });

  app.post('/connections/:id/test', async (req) => {
    requireCan(req, 'config:global');
    const { id } = req.params as { id: string };
    const conn = await getConnectionById(id);
    const creds = await getCredsByConnection(id);
    if (!conn || !creds) throw BadRequest('sin credenciales guardadas');
    const t = await testConnection(conn.channel, creds);
    await recordTest(id, t.ok, t.error ?? null);
    return (await listConnections()).find((s) => s.id === id);
  });

  app.delete('/connections/:id', async (req, reply) => {
    requireCan(req, 'config:global');
    const { id } = req.params as { id: string };
    await removeConnection(id);
    return reply.code(204).send();
  });
}
```

- [ ] **Step 4: Correr el test**

Run: `pnpm --filter @pys/backend test -- connections.routes`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/modules/connections/routes.ts packages/backend/test/connections.routes.test.ts
git commit -m "feat(api): CRUD de conexiones por id (POST/PUT/test/DELETE)"
```

---

## Task 10: Panel `/conexiones` (lista dinámica + alta + edición)

**Files:**
- Rewrite: `packages/panel/src/features/connections/connectionsApi.ts`
- Rewrite: `packages/panel/src/features/connections/ConexionesPage.tsx`

- [ ] **Step 1: Reescribir `connectionsApi.ts`**

```ts
import { api } from '../../lib/api.js';
import type { ConnectionStatus, ConnectionInput } from '@pys/shared';

export const connectionsApi = {
  list: () => api.get<ConnectionStatus[]>('/connections'),
  create: (input: ConnectionInput) => api.post<ConnectionStatus>('/connections', input),
  update: (id: string, patch: Partial<Pick<ConnectionInput, 'label' | 'isActive' | 'flowId' | 'creds'>>) =>
    api.put<ConnectionStatus>(`/connections/${id}`, patch),
  test: (id: string) => api.post<ConnectionStatus>(`/connections/${id}/test`),
  remove: (id: string) => api.delete<void>(`/connections/${id}`),
};
```

> Verificar la firma real de `api.post`/`api.put` en `packages/panel/src/lib/api.ts` (algunos toman `(url, body)`); ajustar si difiere. No cambiar `api.ts`.

- [ ] **Step 2: Reescribir `ConexionesPage.tsx`**

Reemplazar el archivo por una página que (a) lista N conexiones, (b) tiene un formulario de alta (canal → provider → label → creds + flujo + activo), (c) permite editar/test/borrar cada fila. Para flujos, traer la lista con un fetch a `/flows` (reusar `flowsApi` de `features/flows/flowsApi.ts` si existe un `list()`; si no, dropdown solo con "Default del canal").

```tsx
import { useEffect, useState } from 'react';
import type { ConnectionStatus, ConnectionInput, Channel, Provider } from '@pys/shared';
import { connectionsApi } from './connectionsApi.js';
import { Button } from '../../ui/components.js';
import { useAuth } from '../../lib/auth.js';

const CHANNELS: { value: Channel; label: string }[] = [
  { value: 'whatsapp', label: 'WhatsApp' }, { value: 'instagram', label: 'Instagram' },
  { value: 'messenger', label: 'Messenger' }, { value: 'tiktok', label: 'TikTok' },
];
const PROVIDERS_BY_CHANNEL: Record<Channel, Provider[]> = {
  whatsapp: ['cloud_api', 'evolution'], instagram: ['meta'], messenger: ['meta'], tiktok: ['tiktok'],
};
const FIELDS: Record<string, { key: string; label: string; optional?: boolean }[]> = {
  whatsapp: [{ key: 'phoneNumberId', label: 'Phone Number ID' }, { key: 'accessToken', label: 'Access Token' }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  instagram: [{ key: 'pageAccessToken', label: 'Page Access Token' }, { key: 'pageId', label: 'Page ID' }, { key: 'igAccountId', label: 'IG Account ID', optional: true }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  messenger: [{ key: 'pageAccessToken', label: 'Page Access Token' }, { key: 'pageId', label: 'Page ID' }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  tiktok: [{ key: 'appKey', label: 'App Key' }, { key: 'appSecret', label: 'App Secret' }, { key: 'accessToken', label: 'Access Token' }],
};
const inputStyle: React.CSSProperties = { width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc', fontSize: 13, marginTop: 2 };

function AddConnection({ onSaved }: { onSaved: () => void }) {
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [provider, setProvider] = useState<Provider>('cloud_api');
  const [label, setLabel] = useState('');
  const [active, setActive] = useState(true);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const evolutionSelected = channel === 'whatsapp' && provider === 'evolution';

  async function save() {
    setBusy(true); setErr(null);
    try {
      const input: ConnectionInput = { channel, provider, label, isActive: active, flowId: null, creds: form as unknown as ConnectionInput['creds'] };
      await connectionsApi.create(input);
      setForm({}); setLabel(''); onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div style={{ border: '1px dashed #aaa', borderRadius: 10, padding: 16, background: '#fafafa', width: 340 }}>
      <b style={{ color: 'var(--navy)' }}>+ Nueva conexión</b>
      <div style={{ marginTop: 8 }}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Canal</label>
        <select style={inputStyle} value={channel} onChange={(e) => { const c = e.target.value as Channel; setChannel(c); setProvider(PROVIDERS_BY_CHANNEL[c][0]!); }}>
          {CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <div style={{ marginTop: 8 }}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Proveedor</label>
        <select style={inputStyle} value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
          {PROVIDERS_BY_CHANNEL[channel].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>
      <div style={{ marginTop: 8 }}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Nombre (label)</label>
        <input style={inputStyle} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ej: Previsionales" />
      </div>
      {evolutionSelected ? (
        <div style={{ fontSize: 12, color: '#a60', marginTop: 10 }}>Evolution (QR) disponible en B2 — próximamente.</div>
      ) : (FIELDS[channel] ?? []).map((f) => (
        <div key={f.key} style={{ marginTop: 8 }}>
          <label style={{ fontSize: 11, fontWeight: 700 }}>{f.label}{f.optional ? ' (opcional)' : ''}</label>
          <input style={inputStyle} type={f.key.toLowerCase().includes('secret') || f.key.toLowerCase().includes('token') ? 'password' : 'text'}
            value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
        </div>
      ))}
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, marginTop: 8 }}>
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Activa
      </label>
      {err && <div style={{ color: '#900', fontSize: 12, marginTop: 6 }}>{err}</div>}
      <div style={{ marginTop: 10 }}>
        <Button onClick={() => void save()} disabled={busy || evolutionSelected || !label}>{busy ? 'Guardando…' : 'Crear'}</Button>
      </div>
    </div>
  );
}

function ConnectionCard({ st, onSaved }: { st: ConnectionStatus; onSaved: () => void }) {
  const [active, setActive] = useState(st.isActive);
  async function toggle() { await connectionsApi.update(st.id, { isActive: !active }); setActive(!active); onSaved(); }
  async function test() { await connectionsApi.test(st.id); onSaved(); }
  async function remove() { if (!confirm(`¿Borrar la conexión "${st.label}"?`)) return; await connectionsApi.remove(st.id); onSaved(); }
  const dot = st.lastTestOk === false ? '🔴' : st.isActive ? '🟢' : '⚪';
  return (
    <div style={{ border: '1px solid #ddd', borderRadius: 10, padding: 16, background: '#fff', width: 340 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <b style={{ color: 'var(--navy)' }}>{st.label}</b>
        <span style={{ fontSize: 12 }}>{dot} {st.isActive ? 'activa' : 'inactiva'}</span>
      </div>
      <div style={{ fontSize: 11, color: '#888', marginTop: 4 }}>
        {st.channel} · {st.provider} · {st.identityKey ?? 'sin identityKey (recargá creds)'}
      </div>
      <div style={{ fontSize: 11, color: st.lastTestOk === false ? '#900' : '#888', marginTop: 4 }}>
        {st.lastTestAt ? (st.lastTestOk ? 'Último test: OK' : `Último test: ${st.lastTestError ?? 'error'}`) : 'Sin probar'}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <Button variant="ghost" onClick={() => void toggle()}>{active ? 'Desactivar' : 'Activar'}</Button>
        <Button variant="ghost" onClick={() => void test()}>Probar</Button>
        <Button variant="ghost" onClick={() => void remove()}>Borrar</Button>
      </div>
    </div>
  );
}

export function ConexionesPage() {
  const { user } = useAuth();
  const [list, setList] = useState<ConnectionStatus[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = () => connectionsApi.list().then(setList).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => { void load(); }, []);
  if (user && user.role !== 'admin') return <div style={{ padding: 24, color: 'var(--muted)' }}>Solo los administradores pueden configurar conexiones.</div>;

  return (
    <div style={{ padding: 20 }}>
      <h2 style={{ color: 'var(--navy)', marginTop: 0 }}>Conexiones de canales</h2>
      <p style={{ color: 'var(--muted)', fontSize: 13, maxWidth: 640 }}>
        Cada número/cuenta es una conexión. Las credenciales se guardan cifradas. Sin conexión activa, el número funciona en modo simulado.
      </p>
      {error && <div style={{ color: '#900', marginBottom: 10 }}>{error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        {list.map((st) => <ConnectionCard key={st.id} st={st} onSaved={() => void load()} />)}
        <AddConnection onSaved={() => void load()} />
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Typecheck + build del panel**

Run: `pnpm -r typecheck && pnpm --filter @pys/panel build`
Expected: typecheck monorepo limpio; build del panel OK.

- [ ] **Step 4: Commit**

```bash
git add packages/panel/src/features/connections/
git commit -m "feat(panel): /conexiones lista dinámica de N conexiones + alta por canal/provider"
```

---

## Task 11: E2E — dos números WhatsApp → dos conversaciones

**Files:**
- Create: `packages/backend/test/e2e.multi-numero.test.ts`
- Create: `packages/backend/test/fixtures/whatsapp-num2.json`

- [ ] **Step 1: Fixture del segundo número**

Crear `test/fixtures/whatsapp-num2.json` (mismo contacto `wa_id`, distinto `phone_number_id`):

```json
{
  "object": "whatsapp_business_account",
  "entry": [{
    "id": "WABA_ID",
    "changes": [{
      "field": "messages",
      "value": {
        "metadata": { "display_phone_number": "549110000002", "phone_number_id": "PNID_2" },
        "contacts": [{ "profile": { "name": "María González" }, "wa_id": "5491150000001" }],
        "messages": [{ "from": "5491150000001", "id": "wamid.NUM2", "timestamp": "1780000100", "type": "text", "text": { "body": "Escribo al segundo número" } }]
      }
    }]
  }]
}
```

(El fixture base `whatsapp.json` tiene `phone_number_id: PNID_FIX` y `id: wamid.HBgABC123`.)

- [ ] **Step 2: Escribir el test e2e (falla)**

Crear `test/e2e.multi-numero.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations, channelIdentities } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { createConnection } from '../src/channels/connections.js';
import type { WhatsappCreds } from '@pys/shared';
import waNum1 from './fixtures/whatsapp.json';
import waNum2 from './fixtures/whatsapp-num2.json';

const wa = (phoneNumberId: string): WhatsappCreds => ({ phoneNumberId, accessToken: 't', verifyToken: 'v', appSecret: 's' });

async function clearDedup() { const k = await redis.keys('dedup:*'); if (k.length) await redis.del(...k); }

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await clearDedup(); });

describe('multi-número: mismo contacto a dos números = dos conversaciones', () => {
  it('separa por connectionId', async () => {
    const c1 = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'Num1', creds: wa('PNID_FIX'), isActive: true, flowId: null });
    const c2 = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'Num2', creds: wa('PNID_2'), isActive: true, flowId: null });

    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waNum1 });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waNum2 });

    const convs = await db.select().from(conversations);
    expect(convs).toHaveLength(2);
    expect(new Set(convs.map((c) => c.connectionId))).toEqual(new Set([c1.id, c2.id]));
    // Un solo contacto/identidad (mismo wa_id):
    expect(await db.select().from(channelIdentities)).toHaveLength(1);
  });
});
```

- [ ] **Step 3: Correr (debería pasar con la lógica de Task 6)**

Run: `pnpm --filter @pys/backend test -- e2e.multi-numero`
Expected: PASS. Si falla por unicidad de `channel_identities`, confirmar que `resolveConversation` no recrea identidad y que el índice único de conversaciones es `(channelIdentityId, connectionId)`.

- [ ] **Step 4: Commit**

```bash
git add packages/backend/test/e2e.multi-numero.test.ts packages/backend/test/fixtures/whatsapp-num2.json
git commit -m "test(e2e): mismo contacto a dos números = dos conversaciones por connectionId"
```

---

## Task 12: Suite completa, typecheck, build + cierre

**Files:** ninguno nuevo (verificación + memoria).

- [ ] **Step 1: Matar workers leftover**

Asegurarse de que no haya procesos `workers/main.ts` corriendo (roban jobs de Redis). En Windows: cerrar terminales con worker activo, o `Get-Process node | Stop-Process` si no hay otro node crítico.

- [ ] **Step 2: Suite backend completa**

Run: `pnpm --filter @pys/backend test`
Expected: verde salvo el flake preexistente documentado `e2e 'camino feliz'` (pasa aislado: `pnpm --filter @pys/backend test -- e2e.pipeline`). Si falla algún test de canales/conexiones/flujo, arreglar antes de seguir.

- [ ] **Step 3: Typecheck monorepo + build panel**

Run: `pnpm -r typecheck && pnpm --filter @pys/panel build`
Expected: limpio + build OK.

- [ ] **Step 4: Buscar callers huérfanos del API viejo**

Run: `grep -rn "getActiveCreds\|saveConnection\|getCreds\b\|listStatus\|getAdapter(" packages/backend/src packages/panel/src`
Expected: 0 referencias a `getActiveCreds`/`saveConnection`/`listStatus`/`getCreds(` viejos; todos los `getAdapter(` con dos argumentos. Arreglar cualquier resto (seed, scripts `sim:inbound`, `mock:stream`).

- [ ] **Step 5: Revisar el inyector `sim:inbound`**

Verificar `packages/backend/src/**/sim-inbound*` (o el script referido por `pnpm sim:inbound`): el payload WhatsApp que arma debe incluir `metadata.phone_number_id` para que rutee a una conexión. Si no lo incluye, agregarlo (parametrizable por `--phone-number-id`, default a un valor seedeable). Commit aparte si se toca.

- [ ] **Step 6: Commit final (si hubo ajustes) + actualizar memoria del proyecto**

```bash
git add -A && git commit -m "chore(b1): ajustes finales de integración multi-conexión"
```

Actualizar `memory/sub-proyecto-b-conexiones-canales.md`: marcar **B1 IMPLEMENTADO** con el rango de commits y los gaps conocidos (identityKey NULL en conexiones viejas hasta re-guardar; Evolution provider presente pero sin adapter → B2; multi-cuenta IG/Msgr no QA-eado a fondo).

---

## Self-Review (cobertura del spec)

- **§3 Modelo** → Tasks 1, 2 (provider/label/identityKey/flowId, conversations.connectionId, índice). ✅
- **§4 Ruteo entrante** (recipientKey, descarte+log, HMAC/verify por conexión) → Tasks 4, 6. ✅
- **§5 Salida por conexión** → Task 7. ✅
- **§6 Resolución de flujo** (connection.flowId → default) → Task 8. ✅
- **§7 API CRUD por id** → Task 9. ✅
- **§8 Panel lista dinámica** → Task 10. ✅
- **§9 Migración + backfill** → Task 2 (steps 4-6). ✅
- **§10 Testing** (unit conexiones/ruteo/flujo/HMAC, e2e dos números, outbound) → Tasks 3,4,6,7,8,11. ✅
- **Gotchas** (workers leftover, flake, no tocar processor watermark, secretos) → notas + Task 12. ✅

**Consistencia de tipos:** `createConnection`/`updateConnection`/`deriveIdentityKey`/`getConnectionByIdentityKey`/`getCredsByConnection`/`findByVerifyToken` (Task 3) usadas idénticas en Tasks 6,7,8,9. `findActiveFlow(connectionId, channel, flowId)` (Task 8) consistente entre interface, InMemory, Drizzle y flow-policy. `recipientKey`/`recipientKeys` (Task 4) consistentes en types/adapters/registry/webhook. `enqueueOutbound({..., connectionId})` (Task 7) consistente entre queue/processor/runtime. `OutboundJob` definido en runtime y usado en el test de Task 7.
