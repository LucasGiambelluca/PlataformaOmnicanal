# Conexiones de canales (Sub-proyecto B) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir conectar cuentas reales (WhatsApp/Meta IG/Messenger/TikTok) desde el panel: el admin carga credenciales por canal, se guardan cifradas (AES-256-GCM) en la DB, y los adapters las usan para enviar/recibir de verdad — SIM si no hay conexión activa.

**Architecture:** Tabla `channel_connections` (una por canal, blob cifrado). Servicio `channels/connections.ts` cifra/descifra/upserta. `ChannelAdapter.send(msg, creds?)` recibe credenciales **inyectadas** (sin DB en el adapter); el worker outbound resuelve `getActiveCreds(channel)` y las pasa (SIM si `CHANNELS_SIM` o sin conexión). El webhook GET verify y POST firma usan verify token / app secret de la conexión (fallback env). Rutas `modules/connections/` (admin) + página `/conexiones` admin-only.

**Tech Stack:** TypeScript ESM (`.js` imports), Fastify + Drizzle + Postgres, `node:crypto` (AES-256-GCM), Vitest (TDD, Docker PG/Redis), React 19 + Vite.

---

## Scope note

Refinamiento sobre el spec: el check SIM vive en el **worker outbound**, no en el adapter. El
adapter: `creds → real`, `sin creds → SIM`. El worker: `creds = CHANNELS_SIM ? undefined :
getActiveCreds(channel)`. Así los tests (CHANNELS_SIM=true, sin conexiones) quedan en SIM, y los
tests de send-real llaman al adapter directo con creds + fetch mockeado.

Fuera de alcance (sub-proyecto B): OAuth, múltiples conexiones por canal, TikTok send real,
prellenado de secretos, cache de creds, rotación de key.

## File Structure

**`@pys/shared`:**
- Modify: `packages/shared/src/channel-creds.ts` (create) — tipos de credencial; re-export en index.

**Backend:**
- Create: `packages/backend/src/core/crypto.ts` — AES-256-GCM.
- Modify: `packages/backend/src/core/config.ts` — `channelsTokenKey`.
- Modify: `packages/backend/src/db/schema.ts` — tabla `channelConnections`.
- Create (gen): `packages/backend/drizzle/0005_*.sql`.
- Modify: `packages/backend/test/helpers/db.ts` — TRUNCATE incluye `channel_connections`.
- Create: `packages/backend/src/channels/connections.ts` — servicio.
- Create: `packages/backend/src/channels/test-connection.ts` — test a la plataforma.
- Modify: `packages/backend/src/channels/types.ts` — `send(msg, creds?)`.
- Modify: `packages/backend/src/channels/{whatsapp,meta-messaging,tiktok}.ts` — usar creds.
- Modify: `packages/backend/src/workers/runtime.ts` — resolver creds y pasarlas.
- Modify: `packages/backend/src/modules/webhooks/routes.ts` — verify token + appSecret por conexión.
- Create: `packages/backend/src/modules/connections/routes.ts` — REST.
- Modify: `packages/backend/src/app.ts` — registrar `connectionsRoutes`.
- Modify: `packages/backend/vitest.config.ts` — `CHANNELS_TOKEN_KEY` dummy.

**Panel:**
- Create: `packages/panel/src/features/connections/connectionsApi.ts`.
- Create: `packages/panel/src/features/connections/ConexionesPage.tsx`.
- Modify: `packages/panel/src/app/router.tsx` — ruta `/conexiones`.
- Modify: `packages/panel/src/app/AppLayout.tsx` — nav adminOnly.

---

## Preflight

- [ ] **Infra + baseline.** `docker compose ps` (db+redis Up). `pnpm --filter @pys/backend exec vitest run channels signature webhooks` → verdes (baseline de canales).

---

## Task 1: Tipos de credencial en `@pys/shared`

**Files:**
- Create: `packages/shared/src/channel-creds.ts`
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: Escribir los tipos**

`packages/shared/src/channel-creds.ts`:

```ts
export interface WhatsappCreds { phoneNumberId: string; accessToken: string; verifyToken: string; appSecret: string }
export interface MetaCreds { pageAccessToken: string; pageId: string; igAccountId?: string; verifyToken: string; appSecret: string }
export interface TiktokCreds { appKey: string; appSecret: string; accessToken: string }
export type ChannelCreds = WhatsappCreds | MetaCreds | TiktokCreds;

export interface ConnectionStatus {
  channel: string;
  configured: boolean;
  isActive: boolean;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}
```

- [ ] **Step 2: Re-export**

En `packages/shared/src/index.ts`, agregar: `export * from './channel-creds.js';`

- [ ] **Step 3: Build**

Run: `pnpm --filter @pys/shared build`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/shared/src/channel-creds.ts packages/shared/src/index.ts
git commit -m "feat(canales): tipos de credencial por canal en @pys/shared"
```

---

## Task 2: Cifrado AES-256-GCM (`core/crypto.ts`)

**Files:**
- Create: `packages/backend/src/core/crypto.ts`
- Modify: `packages/backend/src/core/config.ts`
- Modify: `packages/backend/vitest.config.ts`
- Test: `packages/backend/test/crypto.test.ts`

- [ ] **Step 1: Config + env de test**

En `packages/backend/src/core/config.ts`, dentro del objeto `config`, agregar (tras `metaVerifyToken`):

```ts
  // Clave AES-256-GCM (32 bytes = 64 hex) para cifrar credenciales de canal en DB.
  channelsTokenKey: process.env.CHANNELS_TOKEN_KEY ?? '',
```

En `packages/backend/vitest.config.ts`, dentro de `env`, agregar:

```ts
      CHANNELS_TOKEN_KEY: '0000000000000000000000000000000000000000000000000000000000000000',
```

- [ ] **Step 2: Test que falla** — `packages/backend/test/crypto.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { encryptJson, decryptJson } from '../src/core/crypto.js';

describe('crypto AES-256-GCM', () => {
  it('round-trip: descifra lo que cifró', () => {
    const obj = { accessToken: 'sk-abc', phoneNumberId: '123' };
    const blob = encryptJson(obj);
    expect(decryptJson(blob)).toEqual(obj);
  });
  it('produce blob distinto cada vez (IV aleatorio)', () => {
    expect(encryptJson({ a: 1 })).not.toBe(encryptJson({ a: 1 }));
  });
  it('lanza si el blob fue alterado', () => {
    const blob = encryptJson({ a: 1 });
    const tampered = blob.slice(0, -4) + (blob.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA');
    expect(() => decryptJson(tampered)).toThrow();
  });
});
```

- [ ] **Step 3: Verificar FAIL**

Run: `pnpm --filter @pys/backend exec vitest run crypto`
Expected: FAIL (módulo no existe).

- [ ] **Step 4: Implementar** — `packages/backend/src/core/crypto.ts`:

```ts
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from './config.js';

const IV_LEN = 12;
const TAG_LEN = 16;

function key(): Buffer {
  const hex = config.channelsTokenKey;
  if (!hex || hex.length !== 64) throw new Error('CHANNELS_TOKEN_KEY ausente o inválida (se esperan 64 hex chars)');
  return Buffer.from(hex, 'hex');
}

/** AES-256-GCM → base64( iv[12] ‖ authTag[16] ‖ ciphertext ). */
export function encryptJson(obj: unknown): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const pt = Buffer.from(JSON.stringify(obj), 'utf8');
  const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString('base64');
}

export function decryptJson(blob: string): unknown {
  const buf = Buffer.from(blob, 'base64');
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ct = buf.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return JSON.parse(pt.toString('utf8'));
}
```

- [ ] **Step 5: Verificar PASS**

Run: `pnpm --filter @pys/backend exec vitest run crypto`
Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/core/crypto.ts packages/backend/src/core/config.ts packages/backend/vitest.config.ts packages/backend/test/crypto.test.ts
git commit -m "feat(canales): cifrado AES-256-GCM para credenciales (core/crypto)"
```

---

## Task 3: Tabla `channel_connections`

**Files:**
- Modify: `packages/backend/src/db/schema.ts`
- Modify: `packages/backend/test/helpers/db.ts`
- Create (gen): `packages/backend/drizzle/0005_*.sql`

- [ ] **Step 1: Schema**

Al final de `packages/backend/src/db/schema.ts`:

```ts
export const channelConnections = pgTable('channel_connections', {
  id: uuid('id').defaultRandom().primaryKey(),
  channel: channelEnum('channel').notNull(),
  credentialsEnc: text('credentials_enc').notNull(),
  isActive: boolean('is_active').notNull().default(false),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestOk: boolean('last_test_ok'),
  lastTestError: text('last_test_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ channelIdx: uniqueIndex('chconn_channel_idx').on(t.channel) }));
```

(`channelEnum`, `uniqueIndex`, `text`, `boolean`, `timestamp`, `uuid` ya están importados.)

- [ ] **Step 2: Reset de tests**

En `packages/backend/test/helpers/db.ts`, agregar `channel_connections` al TRUNCATE (al inicio de la lista, antes de las tablas con FK):

```ts
  await sql`TRUNCATE TABLE
    channel_connections, flow_executions, flows,
    handoff_events, messages, intake_forms, appointments, legalsurf_orders,
    conversations, channel_identities, contacts, users, offices
    RESTART IDENTITY CASCADE`;
```

- [ ] **Step 3: Generar + aplicar migración**

Run: `pnpm --filter @pys/backend db:generate` → crea `drizzle/0005_*.sql` con `CREATE TABLE channel_connections`. Verificar el SQL.
Run: `pnpm --filter @pys/backend db:migrate` → aplica.
Run: `pnpm --filter @pys/backend typecheck` → PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/backend/src/db/schema.ts packages/backend/test/helpers/db.ts packages/backend/drizzle
git commit -m "feat(canales): tabla channel_connections (migracion 0005)"
```

---

## Task 4: Servicio `connections.ts`

**Files:**
- Create: `packages/backend/src/channels/connections.ts`
- Test: `packages/backend/test/connections.service.test.ts`

- [ ] **Step 1: Test que falla** — `packages/backend/test/connections.service.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { getCreds, getActiveCreds, saveConnection, listStatus, removeConnection, recordTest } from '../src/channels/connections.js';
import { db } from '../src/db/client.js';
import { channelConnections } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { resetDb, closeDb } from './helpers/db.js';
import type { WhatsappCreds } from '@pys/shared';

const wa: WhatsappCreds = { phoneNumberId: '123', accessToken: 'tok', verifyToken: 'vt', appSecret: 'as' };

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await closeDb(); });

describe('connections service', () => {
  it('saveConnection cifra (no guarda texto plano) y getCreds descifra', async () => {
    await saveConnection('whatsapp', wa, true);
    const [row] = await db.select().from(channelConnections).where(eq(channelConnections.channel, 'whatsapp'));
    expect(row!.credentialsEnc).not.toContain('tok');           // cifrado
    expect(await getCreds('whatsapp')).toEqual(wa);             // descifra
  });
  it('upsert: una sola fila por canal', async () => {
    await saveConnection('whatsapp', wa, false);
    await saveConnection('whatsapp', { ...wa, accessToken: 'tok2' }, true);
    const rows = await db.select().from(channelConnections).where(eq(channelConnections.channel, 'whatsapp'));
    expect(rows.length).toBe(1);
    expect((await getCreds('whatsapp') as WhatsappCreds).accessToken).toBe('tok2');
  });
  it('getActiveCreds null si inactiva', async () => {
    await saveConnection('whatsapp', wa, false);
    expect(await getActiveCreds('whatsapp')).toBe(null);
    await saveConnection('whatsapp', wa, true);
    expect(await getActiveCreds('whatsapp')).toEqual(wa);
  });
  it('listStatus enmascara (sin secretos) y cubre los 4 canales', async () => {
    await saveConnection('whatsapp', wa, true);
    const st = await listStatus();
    expect(st.length).toBe(4);
    const waSt = st.find((s) => s.channel === 'whatsapp')!;
    expect(waSt.configured).toBe(true);
    expect(JSON.stringify(st)).not.toContain('tok');
  });
  it('recordTest persiste resultado; removeConnection borra', async () => {
    await saveConnection('whatsapp', wa, true);
    await recordTest('whatsapp', false, 'boom');
    expect((await listStatus()).find((s) => s.channel === 'whatsapp')!.lastTestError).toBe('boom');
    await removeConnection('whatsapp');
    expect(await getCreds('whatsapp')).toBe(null);
  });
});
```

- [ ] **Step 2: Verificar FAIL**

Run: `pnpm --filter @pys/backend exec vitest run connections.service`
Expected: FAIL.

- [ ] **Step 3: Implementar** — `packages/backend/src/channels/connections.ts`:

```ts
import { eq } from 'drizzle-orm';
import { CHANNELS, type Channel, type ChannelCreds, type ConnectionStatus } from '@pys/shared';
import { db } from '../db/client.js';
import { channelConnections } from '../db/schema.js';
import { encryptJson, decryptJson } from '../core/crypto.js';

async function row(channel: Channel) {
  return (await db.select().from(channelConnections).where(eq(channelConnections.channel, channel)))[0];
}

export async function getCreds(channel: Channel): Promise<ChannelCreds | null> {
  const r = await row(channel);
  if (!r) return null;
  try { return decryptJson(r.credentialsEnc) as ChannelCreds; }
  catch { return null; } // credencial corrupta / key cambiada → tratar como sin conexión
}

export async function getActiveCreds(channel: Channel): Promise<ChannelCreds | null> {
  const r = await row(channel);
  if (!r || !r.isActive) return null;
  try { return decryptJson(r.credentialsEnc) as ChannelCreds; }
  catch { return null; }
}

export async function saveConnection(channel: Channel, creds: ChannelCreds, isActive: boolean): Promise<void> {
  const credentialsEnc = encryptJson(creds);
  await db.insert(channelConnections).values({ channel, credentialsEnc, isActive })
    .onConflictDoUpdate({ target: channelConnections.channel, set: { credentialsEnc, isActive, updatedAt: new Date() } });
}

export async function recordTest(channel: Channel, ok: boolean, error: string | null): Promise<void> {
  await db.update(channelConnections).set({ lastTestAt: new Date(), lastTestOk: ok, lastTestError: error })
    .where(eq(channelConnections.channel, channel));
}

export async function removeConnection(channel: Channel): Promise<void> {
  await db.delete(channelConnections).where(eq(channelConnections.channel, channel));
}

export async function listStatus(): Promise<ConnectionStatus[]> {
  const rows = await db.select().from(channelConnections);
  const byChannel = new Map(rows.map((r) => [r.channel, r]));
  return CHANNELS.map((channel) => {
    const r = byChannel.get(channel);
    return {
      channel,
      configured: !!r,
      isActive: r?.isActive ?? false,
      lastTestAt: r?.lastTestAt?.toISOString() ?? null,
      lastTestOk: r?.lastTestOk ?? null,
      lastTestError: r?.lastTestError ?? null,
    };
  });
}
```

- [ ] **Step 4: Verificar PASS**

Run: `pnpm --filter @pys/backend exec vitest run connections.service`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/channels/connections.ts packages/backend/test/connections.service.test.ts
git commit -m "feat(canales): servicio de conexiones (cifra/descifra/upsert por canal)"
```

---

## Task 5: `test-connection.ts`

**Files:**
- Create: `packages/backend/src/channels/test-connection.ts`
- Test: `packages/backend/test/test-connection.test.ts`

- [ ] **Step 1: Test que falla** — `packages/backend/test/test-connection.test.ts`:

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { testConnection } from '../src/channels/test-connection.js';
import type { WhatsappCreds, MetaCreds, TiktokCreds } from '@pys/shared';

afterEach(() => vi.restoreAllMocks());

const wa: WhatsappCreds = { phoneNumberId: '123', accessToken: 'tok', verifyToken: 'vt', appSecret: 'as' };
const meta: MetaCreds = { pageAccessToken: 'pt', pageId: 'pid', verifyToken: 'vt', appSecret: 'as' };
const tt: TiktokCreds = { appKey: 'k', appSecret: 's', accessToken: 'a' };

describe('testConnection', () => {
  it('whatsapp ok si la API responde 200', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    expect(await testConnection('whatsapp', wa)).toEqual({ ok: true });
  });
  it('whatsapp falla si la API responde !ok', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"error":"bad"}', { status: 401 }));
    const r = await testConnection('whatsapp', wa);
    expect(r.ok).toBe(false);
  });
  it('meta usa pageId', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await testConnection('messenger', meta);
    expect(String(spy.mock.calls[0]![0])).toContain('pid');
  });
  it('tiktok soft-ok sin llamar API', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    expect(await testConnection('tiktok', tt)).toEqual({ ok: true });
    expect(spy).not.toHaveBeenCalled();
  });
  it('no filtra la credencial en el error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network tok-leak'));
    const r = await testConnection('whatsapp', wa);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain('tok');
  });
});
```

- [ ] **Step 2: Verificar FAIL**

Run: `pnpm --filter @pys/backend exec vitest run test-connection`
Expected: FAIL.

- [ ] **Step 3: Implementar** — `packages/backend/src/channels/test-connection.ts`:

```ts
import type { Channel, ChannelCreds, WhatsappCreds, MetaCreds } from '@pys/shared';

const GRAPH = 'https://graph.facebook.com/v20.0';

export async function testConnection(channel: Channel, creds: ChannelCreds): Promise<{ ok: boolean; error?: string }> {
  try {
    if (channel === 'whatsapp') {
      const c = creds as WhatsappCreds;
      const res = await fetch(`${GRAPH}/${c.phoneNumberId}?access_token=${encodeURIComponent(c.accessToken)}`);
      return res.ok ? { ok: true } : { ok: false, error: `Graph API ${res.status}` };
    }
    if (channel === 'instagram' || channel === 'messenger') {
      const c = creds as MetaCreds;
      const res = await fetch(`${GRAPH}/${c.pageId}?access_token=${encodeURIComponent(c.pageAccessToken)}`);
      return res.ok ? { ok: true } : { ok: false, error: `Graph API ${res.status}` };
    }
    // tiktok: send es stub; no hay endpoint de prueba. Soft-ok: credenciales guardadas.
    return { ok: true };
  } catch {
    // No incluir creds en el error (no filtrar tokens).
    return { ok: false, error: 'Error de red al probar la conexión' };
  }
}
```

- [ ] **Step 4: Verificar PASS**

Run: `pnpm --filter @pys/backend exec vitest run test-connection`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/channels/test-connection.ts packages/backend/test/test-connection.test.ts
git commit -m "feat(canales): testConnection (prueba contra Graph API, tiktok soft-ok)"
```

---

## Task 6: Adapters `send(msg, creds?)`

**Files:**
- Modify: `packages/backend/src/channels/types.ts`
- Modify: `packages/backend/src/channels/whatsapp.ts`
- Modify: `packages/backend/src/channels/meta-messaging.ts`
- Modify: `packages/backend/src/channels/tiktok.ts`
- Test: `packages/backend/test/adapter-send.test.ts`

- [ ] **Step 1: Test que falla** — `packages/backend/test/adapter-send.test.ts`:

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { whatsappAdapter } from '../src/channels/whatsapp.js';
import { makeMetaAdapter } from '../src/channels/meta-messaging.js';
import type { WhatsappCreds, MetaCreds } from '@pys/shared';

afterEach(() => vi.restoreAllMocks());
const msg = { channel: 'whatsapp' as const, externalUserId: 'u1', text: 'hola' };
const wa: WhatsappCreds = { phoneNumberId: 'PN1', accessToken: 'TOK', verifyToken: 'vt', appSecret: 'as' };

describe('adapter send con creds inyectadas', () => {
  it('sin creds → SIM (no llama fetch, providerMessageId sim-*)', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const r = await whatsappAdapter.send(msg);
    expect(spy).not.toHaveBeenCalled();
    expect(r.ok).toBe(true);
    expect(r.providerMessageId).toMatch(/^sim-/);
  });
  it('con creds → fetch real usando phoneNumberId+token', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"messages":[{"id":"wamid.X"}]}', { status: 200 }));
    const r = await whatsappAdapter.send(msg, wa);
    expect(String(spy.mock.calls[0]![0])).toContain('PN1');
    expect(spy.mock.calls[0]![1]!.headers).toMatchObject({ authorization: 'Bearer TOK' });
    expect(r).toMatchObject({ ok: true, providerMessageId: 'wamid.X' });
  });
  it('meta con creds usa pageAccessToken', async () => {
    const meta: MetaCreds = { pageAccessToken: 'PGT', pageId: 'p', verifyToken: 'vt', appSecret: 'as' };
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"message_id":"m1"}', { status: 200 }));
    const r = await makeMetaAdapter('messenger').send({ channel: 'messenger', externalUserId: 'u', text: 'h' }, meta);
    expect(String(spy.mock.calls[0]![0])).toContain('PGT');
    expect(r).toMatchObject({ ok: true, providerMessageId: 'm1' });
  });
});
```

- [ ] **Step 2: Verificar FAIL**

Run: `pnpm --filter @pys/backend exec vitest run adapter-send`
Expected: FAIL (send no acepta creds / sigue mirando config.channelsSim).

- [ ] **Step 3: Cambiar la interfaz** — `packages/backend/src/channels/types.ts`, en `ChannelAdapter`:

```ts
import type { Channel, MsgType, ChannelCreds } from '@pys/shared';
// ...
  send(msg: OutboundMessage, creds?: ChannelCreds): Promise<SendResult>;
```

(agregar `ChannelCreds` al import de `@pys/shared`.)

- [ ] **Step 4: whatsapp** — en `packages/backend/src/channels/whatsapp.ts`, reemplazar `send`:

```ts
  async send(msg: OutboundMessage, creds?: ChannelCreds): Promise<SendResult> {
    if (!creds) return simSend(msg);
    const c = creds as WhatsappCreds;
    try {
      const res = await fetch(`https://graph.facebook.com/v20.0/${c.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${c.accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: msg.externalUserId, type: 'text', text: { body: msg.text } }),
      });
      const json = (await res.json()) as { messages?: { id: string }[] };
      return { ok: res.ok, providerMessageId: json.messages?.[0]?.id ?? null };
    } catch (e) {
      return { ok: false, providerMessageId: null, error: (e as Error).message };
    }
  },
```

Imports: agregar `import type { ChannelCreds, WhatsappCreds } from '@pys/shared';`. Quitar el uso de `config.channelsSim`/`process.env` en send (el import de `config` puede quedar si se usa en otro lado; acá ya no).

- [ ] **Step 5: meta** — en `packages/backend/src/channels/meta-messaging.ts`, reemplazar `send`:

```ts
    async send(msg: OutboundMessage, creds?: ChannelCreds): Promise<SendResult> {
      if (!creds) return simSend(msg);
      const c = creds as MetaCreds;
      try {
        const res = await fetch(`https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(c.pageAccessToken)}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ recipient: { id: msg.externalUserId }, message: { text: msg.text } }),
        });
        const json = (await res.json()) as { message_id?: string };
        return { ok: res.ok, providerMessageId: json.message_id ?? null };
      } catch (e) { return { ok: false, providerMessageId: null, error: (e as Error).message }; }
    },
```

Imports: `import type { ChannelCreds, MetaCreds } from '@pys/shared';`.

- [ ] **Step 6: tiktok** — en `packages/backend/src/channels/tiktok.ts`, reemplazar `send`:

```ts
  async send(msg: OutboundMessage, creds?: ChannelCreds): Promise<SendResult> {
    if (!creds) return simSend(msg);
    return { ok: false, providerMessageId: null, error: 'TikTok send no implementado (stub)' };
  },
```

Imports: `import type { ChannelCreds } from '@pys/shared';`.

- [ ] **Step 7: Verificar PASS + canales no rotos**

Run: `pnpm --filter @pys/backend exec vitest run adapter-send whatsapp.adapter meta.adapters tiktok.adapter` → PASS.
Run: `pnpm --filter @pys/backend typecheck` → PASS.

- [ ] **Step 8: Commit**

```bash
git add packages/backend/src/channels/types.ts packages/backend/src/channels/whatsapp.ts packages/backend/src/channels/meta-messaging.ts packages/backend/src/channels/tiktok.ts packages/backend/test/adapter-send.test.ts
git commit -m "feat(canales): adapter.send recibe credenciales inyectadas (SIM sin creds)"
```

---

## Task 7: Worker + webhook usan la conexión

**Files:**
- Modify: `packages/backend/src/workers/runtime.ts`
- Modify: `packages/backend/src/modules/webhooks/routes.ts`
- Test: `packages/backend/test/webhooks.routes.test.ts` (extender) + e2e existente sigue verde

- [ ] **Step 1: Worker pasa creds**

En `packages/backend/src/workers/runtime.ts`, en el worker `outbound`, importar el servicio y resolver creds antes de `getAdapter(channel).send(...)`:

```ts
import { getActiveCreds } from '../channels/connections.js';
```

Reemplazar la línea `const res = await getAdapter(channel).send({ channel, externalUserId, text });` por:

```ts
    const creds = config.channelsSim ? undefined : (await getActiveCreds(channel)) ?? undefined;
    const res = await getAdapter(channel).send({ channel, externalUserId, text }, creds);
```

(`config` ya está importado en runtime.ts.)

- [ ] **Step 2: Webhook GET verify por conexión**

En `packages/backend/src/modules/webhooks/routes.ts`, importar el servicio:

```ts
import { getCreds } from '../../channels/connections.js';
```

Reemplazar el handler `app.get('/webhooks/:channel', ...)` por uno que resuelve el verify token de la conexión:

```ts
  app.get('/webhooks/:channel', async (req, reply) => {
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) return reply.code(404).send({ error: 'canal inválido' });
    const q = req.query as Record<string, string | undefined>;
    if (channel === 'tiktok') return reply.code(200).send(q['challenge'] ?? '');
    const creds = await getCreds(channel) as { verifyToken?: string } | null;
    const expected = creds?.verifyToken ?? config.metaVerifyToken;
    if (q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === expected) {
      return reply.code(200).send(q['hub.challenge'] ?? '');
    }
    return reply.code(403).send({ error: 'verify falló' });
  });
```

(El `getAdapter(channel).verify` deja de usarse en la ruta; el método queda para sus tests unitarios.)

- [ ] **Step 3: Webhook POST firma por conexión**

En el mismo archivo, en `app.post('/webhooks/:channel', ...)`, reemplazar el bloque de firma:

```ts
    if (config.channelsVerifySignature && channel !== 'tiktok') {
      const creds = await getCreds(channel) as { appSecret?: string } | null;
      const secret = creds?.appSecret ?? config.metaAppSecret;
      const ok = verifyMetaSignature(req.rawBody ?? Buffer.alloc(0), req.headers['x-hub-signature-256'] as string | undefined, secret);
      if (!ok) return reply.code(401).send({ error: 'firma inválida' });
    }
```

- [ ] **Step 4: Test del verify por conexión**

READ `packages/backend/test/webhooks.routes.test.ts` para el patrón (app + inject). Agregar:

```ts
  it('GET verify usa el verify token de la conexión guardada', async () => {
    const { saveConnection } = await import('../src/channels/connections.js');
    await saveConnection('whatsapp', { phoneNumberId: 'p', accessToken: 't', verifyToken: 'mi-token', appSecret: 's' }, true);
    const ok = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=mi-token&hub.challenge=ABC' });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe('ABC');
    const bad = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=ABC' });
    expect(bad.statusCode).toBe(403);
  });
```

(Si el archivo no tiene `resetDb` en `beforeEach`, agregar la limpieza necesaria o usar un canal sin conexión para el caso fallback. Ajustar al patrón existente.)

- [ ] **Step 5: Verificar**

Run: `pnpm --filter @pys/backend exec vitest run webhooks.routes` → PASS.
Run: `pnpm --filter @pys/backend exec vitest run e2e.pipeline flow-default.e2e` → PASS (siguen en SIM: sin conexiones, worker pasa creds undefined). Si flakean por carga, re-correr el archivo solo.
Run: `pnpm --filter @pys/backend typecheck` → PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/workers/runtime.ts packages/backend/src/modules/webhooks/routes.ts packages/backend/test/webhooks.routes.test.ts
git commit -m "feat(canales): worker outbound y webhook usan credenciales de la conexion"
```

---

## Task 8: Rutas `modules/connections/`

**Files:**
- Create: `packages/backend/src/modules/connections/routes.ts`
- Modify: `packages/backend/src/app.ts`
- Test: `packages/backend/test/connections.routes.test.ts`

- [ ] **Step 1: Test de integración que falla** — `packages/backend/test/connections.routes.test.ts`:

READ `packages/backend/test/flows.routes.test.ts` para el patrón de login admin/agente (`login(role)` → cookie `pys_sid`). Replicarlo.

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { resetDb, closeDb } from './helpers/db.js';
// + imports del patrón de login del archivo flows.routes.test.ts (db, users, hashPassword, etc.)

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await closeDb(); });
beforeEach(async () => { await resetDb(); vi.restoreAllMocks(); });
// login(role): inserta user + POST /auth/login → devuelve sid (copiar de flows.routes.test.ts)

describe('connections routes', () => {
  it('PUT guarda + testea y GET devuelve estado SIN secretos (admin)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    const sid = await login('admin');
    const put = await app.inject({ method: 'PUT', url: '/connections/whatsapp', cookies: { pys_sid: sid },
      payload: { creds: { phoneNumberId: 'p', accessToken: 'SECRET', verifyToken: 'vt', appSecret: 'as' }, isActive: true } });
    expect(put.statusCode).toBe(200);
    const get = await app.inject({ method: 'GET', url: '/connections', cookies: { pys_sid: sid } });
    expect(get.statusCode).toBe(200);
    expect(get.body).not.toContain('SECRET');
    const wa = get.json().find((s: { channel: string }) => s.channel === 'whatsapp');
    expect(wa).toMatchObject({ configured: true, isActive: true, lastTestOk: true });
  });
  it('GET /connections 403 para agente', async () => {
    const sid = await login('agente');
    const res = await app.inject({ method: 'GET', url: '/connections', cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(403);
  });
  it('DELETE borra la conexión (admin)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    const sid = await login('admin');
    await app.inject({ method: 'PUT', url: '/connections/whatsapp', cookies: { pys_sid: sid }, payload: { creds: { phoneNumberId: 'p', accessToken: 't', verifyToken: 'vt', appSecret: 'as' }, isActive: true } });
    const del = await app.inject({ method: 'DELETE', url: '/connections/whatsapp', cookies: { pys_sid: sid } });
    expect(del.statusCode).toBe(204);
  });
});
```

- [ ] **Step 2: Verificar FAIL**

Run: `pnpm --filter @pys/backend exec vitest run connections.routes`
Expected: FAIL.

- [ ] **Step 3: Implementar** — `packages/backend/src/modules/connections/routes.ts`:

```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CHANNELS, type Channel } from '@pys/shared';
import { requireCan } from '../../core/auth/middleware.js';
import { BadRequest } from '../../core/errors.js';
import { getCreds, saveConnection, removeConnection, recordTest, listStatus } from '../../channels/connections.js';
import { testConnection } from '../../channels/test-connection.js';

const whatsappSchema = z.object({ phoneNumberId: z.string().min(1), accessToken: z.string().min(1), verifyToken: z.string().min(1), appSecret: z.string().min(1) });
const metaSchema = z.object({ pageAccessToken: z.string().min(1), pageId: z.string().min(1), igAccountId: z.string().optional(), verifyToken: z.string().min(1), appSecret: z.string().min(1) });
const tiktokSchema = z.object({ appKey: z.string().min(1), appSecret: z.string().min(1), accessToken: z.string().min(1) });

function credsSchema(channel: Channel) {
  if (channel === 'whatsapp') return whatsappSchema;
  if (channel === 'instagram' || channel === 'messenger') return metaSchema;
  return tiktokSchema;
}
function isChannel(s: string): s is Channel { return (CHANNELS as readonly string[]).includes(s); }

export async function connectionsRoutes(app: FastifyInstance) {
  app.get('/connections', async (req) => {
    requireCan(req, 'config:global');
    return listStatus();
  });

  app.put('/connections/:channel', async (req) => {
    requireCan(req, 'config:global');
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) throw BadRequest('canal inválido');
    const body = z.object({ creds: credsSchema(channel), isActive: z.boolean().default(false) }).parse(req.body);
    await saveConnection(channel, body.creds, body.isActive);
    const t = await testConnection(channel, body.creds);
    await recordTest(channel, t.ok, t.error ?? null);
    return (await listStatus()).find((s) => s.channel === channel);
  });

  app.post('/connections/:channel/test', async (req) => {
    requireCan(req, 'config:global');
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) throw BadRequest('canal inválido');
    const creds = await getCreds(channel);
    if (!creds) throw BadRequest('sin credenciales guardadas');
    const t = await testConnection(channel, creds);
    await recordTest(channel, t.ok, t.error ?? null);
    return (await listStatus()).find((s) => s.channel === channel);
  });

  app.delete('/connections/:channel', async (req, reply) => {
    requireCan(req, 'config:global');
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) throw BadRequest('canal inválido');
    await removeConnection(channel);
    return reply.code(204).send();
  });
}
```

- [ ] **Step 4: Registrar en app.ts**

En `packages/backend/src/app.ts`: `import { connectionsRoutes } from './modules/connections/routes.js';` + `await app.register(connectionsRoutes);` (tras `flowsRoutes`).

- [ ] **Step 5: Verificar PASS + typecheck**

Run: `pnpm --filter @pys/backend exec vitest run connections.routes` → PASS.
Run: `pnpm --filter @pys/backend typecheck` → PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/connections packages/backend/src/app.ts packages/backend/test/connections.routes.test.ts
git commit -m "feat(canales): CRUD de conexiones (PUT cifra+testea, GET enmascarado, DELETE; admin)"
```

---

## Task 9: Cliente API del panel

**Files:**
- Create: `packages/panel/src/features/connections/connectionsApi.ts`

- [ ] **Step 1: Escribir el cliente**

`packages/panel/src/features/connections/connectionsApi.ts`:

```ts
import { api } from '../../lib/api.js';
import type { ConnectionStatus, ChannelCreds } from '@pys/shared';

export const connectionsApi = {
  list: () => api.get<ConnectionStatus[]>('/connections'),
  save: (channel: string, creds: ChannelCreds, isActive: boolean) =>
    api.put<ConnectionStatus>(`/connections/${channel}`, { creds, isActive }),
  test: (channel: string) => api.post<ConnectionStatus>(`/connections/${channel}/test`),
  remove: (channel: string) => api.delete<void>(`/connections/${channel}`),
};
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @pys/panel typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/panel/src/features/connections/connectionsApi.ts
git commit -m "feat(canales): cliente API de conexiones en el panel"
```

---

## Task 10: Página `/conexiones` (admin-only)

**Files:**
- Create: `packages/panel/src/features/connections/ConexionesPage.tsx`
- Modify: `packages/panel/src/app/router.tsx`
- Modify: `packages/panel/src/app/AppLayout.tsx`

- [ ] **Step 1: Página**

`packages/panel/src/features/connections/ConexionesPage.tsx`. 4 tarjetas, campos por canal, Guardar/Probar/Borrar, estado. Secretos write-only (no se prellenan).

```tsx
import { useEffect, useState } from 'react';
import type { ConnectionStatus, ChannelCreds } from '@pys/shared';
import { connectionsApi } from './connectionsApi.js';
import { Button } from '../../ui/components.js';
import { useAuth } from '../../lib/auth.js';

const FIELDS: Record<string, { key: string; label: string; optional?: boolean }[]> = {
  whatsapp: [{ key: 'phoneNumberId', label: 'Phone Number ID' }, { key: 'accessToken', label: 'Access Token' }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  instagram: [{ key: 'pageAccessToken', label: 'Page Access Token' }, { key: 'pageId', label: 'Page ID' }, { key: 'igAccountId', label: 'IG Account ID', optional: true }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  messenger: [{ key: 'pageAccessToken', label: 'Page Access Token' }, { key: 'pageId', label: 'Page ID' }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  tiktok: [{ key: 'appKey', label: 'App Key' }, { key: 'appSecret', label: 'App Secret' }, { key: 'accessToken', label: 'Access Token' }],
};
const LABEL: Record<string, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger', tiktok: 'TikTok' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc', fontSize: 13, marginTop: 2 };

function ChannelCard({ st, onSaved }: { st: ConnectionStatus; onSaved: () => void }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [active, setActive] = useState(st.isActive);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fields = FIELDS[st.channel] ?? [];

  async function save() {
    setBusy(true); setErr(null);
    try {
      await connectionsApi.save(st.channel, form as unknown as ChannelCreds, active);
      setForm({}); onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function test() { setErr(null); try { await connectionsApi.test(st.channel); onSaved(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } }
  async function remove() { if (!confirm(`¿Borrar la conexión ${LABEL[st.channel]}?`)) return; await connectionsApi.remove(st.channel); onSaved(); }

  return (
    <div style={{ border: '1px solid #ddd', borderRadius: 10, padding: 16, background: '#fff', width: 320 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b style={{ color: 'var(--navy)' }}>{LABEL[st.channel] ?? st.channel}</b>
        <span style={{ fontSize: 12 }}>{st.configured ? (st.isActive ? '🟢 activo' : '⚪ inactivo') : 'sin configurar (SIM)'}</span>
      </div>
      <div style={{ fontSize: 11, color: st.lastTestOk === false ? '#900' : '#888', marginTop: 4 }}>
        {st.lastTestAt ? (st.lastTestOk ? 'Último test: OK' : `Último test: ${st.lastTestError ?? 'error'}`) : 'Sin probar'}
        {st.configured ? ' · credenciales: sí' : ''}
      </div>
      {fields.map((f) => (
        <div key={f.key} style={{ marginTop: 8 }}>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--navy)' }}>{f.label}{f.optional ? ' (opcional)' : ''}</label>
          <input style={inputStyle} type={f.key.toLowerCase().includes('secret') || f.key.toLowerCase().includes('token') ? 'password' : 'text'}
            value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
            placeholder={st.configured ? '•••••• (dejar para reemplazar)' : ''} />
        </div>
      ))}
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, marginTop: 8 }}>
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Activo
      </label>
      {err && <div style={{ color: '#900', fontSize: 12, marginTop: 6 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <Button onClick={() => void save()} disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Button>
        <Button variant="ghost" onClick={() => void test()}>Probar</Button>
        {st.configured && <Button variant="ghost" onClick={() => void remove()}>Borrar</Button>}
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
        Cargá las credenciales de cada plataforma. Se guardan cifradas. Sin una conexión activa, el canal funciona en modo simulado.
      </p>
      {error && <div style={{ color: '#900', marginBottom: 10 }}>{error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        {list.map((st) => <ChannelCard key={st.channel} st={st} onSaved={() => void load()} />)}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Ruta + nav**

`router.tsx`: importar `ConexionesPage` y agregar `{ path: 'conexiones', element: <ConexionesPage /> }` a los children de AppLayout.
`AppLayout.tsx`: importar un ícono (p.ej. `Plug` de lucide-react); agregar a `NAV`: `{ to: '/conexiones', label: 'Conexiones', icon: Plug, adminOnly: true }`.

- [ ] **Step 3: Verificar**

Run: `pnpm --filter @pys/panel typecheck && pnpm --filter @pys/panel build` → PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/panel/src/features/connections packages/panel/src/app/router.tsx packages/panel/src/app/AppLayout.tsx
git commit -m "feat(canales): pagina /conexiones admin-only (cargar/probar/borrar credenciales)"
```

---

## Task 11: Cierre B — verificación integral

- [ ] **Step 1: Suite backend completa**

Run: `pnpm --filter @pys/backend test`
Expected: PASS (crypto, connections service/routes, test-connection, adapter-send, webhook verify; e2e en SIM sin romper). Nota: frenar cualquier worker de fondo antes (contención de cola con los e2e).

- [ ] **Step 2: Typecheck + build**

Run: `pnpm -r typecheck && pnpm --filter @pys/panel build`
Expected: PASS.

- [ ] **Step 3: Verificación manual**

Generar key dev: `openssl rand -hex 32` → ponerla en `.env` como `CHANNELS_TOKEN_KEY=...`. Reiniciar API+worker. Login admin → `/conexiones`:
1. Cargar credenciales (falsas) de WhatsApp + Activo + Guardar → estado muestra "último test: error" (token falso) — confirma que guardó y testeó.
2. GET de red / DB: `credentials_enc` está cifrado (no se ve el token).
3. Agente no ve el item "Conexiones" ni puede entrar a `/conexiones`.
4. Con `CHANNELS_SIM` no seteado en false → sigue SIM aunque haya conexión (master override); con `CHANNELS_SIM=false` + conexión activa → intentaría envío real.

- [ ] **Step 4: Verificar criterios de aceptación del spec** (`2026-06-10-conexiones-canales-design.md` §"Criterios de aceptación": 1-7).

- [ ] **Step 5: Commit de cierre (si hubo ajustes)**

```bash
git commit -am "chore(canales): cierre sub-proyecto B — conexiones verificadas"
```

---

## Tareas futuras (no en este plan)

- OAuth / Meta Embedded Signup (botón "Conectar con Meta").
- Múltiples conexiones por canal (ruteo entrante por phone_number_id, flujo por conexión).
- TikTok send real (cuando haya acceso a la Messaging API).
- Cache de credenciales descifradas con invalidación.
- Rotación de `CHANNELS_TOKEN_KEY` + re-cifrado.
- Quitar `WA_PHONE_ID`/`WA_TOKEN`/`META_PAGE_TOKEN` del env (ya no se usan en send).
