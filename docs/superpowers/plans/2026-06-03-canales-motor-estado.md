# Canales + Motor de Estado — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir la capa de canales (WhatsApp/IG/Messenger/TikTok contra spec + sim transport) y el motor de estado conversacional (máquina + política enchufable + processor + scheduler) sobre el backend existente, con BullMQ para ingesta async, envío con reintentos y jobs demorados.

**Architecture:** Se suma al `packages/backend` del sub-proyecto 1. Webhooks entran por Fastify, se encolan en BullMQ (Redis) y un proceso worker separado los procesa: debounce de ráfaga → `processor.step` → política decide acciones → respuesta encolada → envío (sim transport). Scheduler con jobs demorados marca `estancada` a las 72hs. La política es una interfaz (`Policy`) con stub determinista; la IA la reemplaza en el sub-proyecto 3.

**Tech Stack:** Node 20 + TS, Fastify, Drizzle, PostgreSQL, Redis (ioredis), **BullMQ**, vitest + supertest. Spec: `docs/superpowers/specs/2026-06-03-canales-motor-estado-design.md`.

**Convención:** Conventional Commits. Cada paso verde cierra un commit. Todo `pnpm` desde la raíz del repo. Postgres+Redis up (`docker compose up -d`), migraciones aplicadas. `vitest` ya tiene `fileParallelism:false` y env de test.

---

## Phase A — Infraestructura (BullMQ + schema)

### Task A1: Config + conexión BullMQ + colas

**Files:**
- Modify: `packages/backend/src/core/config.ts`
- Create: `packages/backend/src/core/queue.ts`
- Modify: `packages/backend/package.json` (dep `bullmq`)
- Modify: `packages/backend/vitest.config.ts` (env de test para delays)

- [ ] **Step 1: Agregar dep**

Run: `pnpm --filter @pys/backend add bullmq`
Expected: `bullmq` en dependencies.

- [ ] **Step 2: Extender `src/core/config.ts`** — agregar al objeto `config` (después de `isProd`):

```ts
  ingestDebounceMs: Number(process.env.INGEST_DEBOUNCE_MS ?? 6000),
  staleMs: Number(process.env.STALE_MS ?? 72 * 60 * 60 * 1000),
  channelsSim: process.env.CHANNELS_SIM !== 'false',
  channelsVerifySignature: process.env.CHANNELS_VERIFY_SIGNATURE === 'true',
  metaAppSecret: process.env.META_APP_SECRET ?? '',
  metaVerifyToken: process.env.META_VERIFY_TOKEN ?? 'dev-verify-token',
```

- [ ] **Step 3: Crear `src/core/queue.ts`**

```ts
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from './config.js';

export const bullConnection = new Redis(config.redisUrl, { maxRetriesPerRequest: null });

export const ingestQueue = new Queue('ingest', { connection: bullConnection });
export const outboundQueue = new Queue('outbound', { connection: bullConnection });
export const schedulerQueue = new Queue('scheduler', { connection: bullConnection });

export async function scheduleFlush(convId: string): Promise<void> {
  const jobId = `flush:${convId}`;
  await ingestQueue.remove(jobId).catch(() => {});
  await ingestQueue.add('flush', { convId }, { jobId, delay: config.ingestDebounceMs, removeOnComplete: true, removeOnFail: true });
}

export async function enqueueOutbound(data: { messageId: string; channel: string; externalUserId: string; text: string }): Promise<void> {
  await outboundQueue.add('send', data, { attempts: 3, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: true, removeOnFail: false });
}

export async function closeQueues(): Promise<void> {
  await ingestQueue.close();
  await outboundQueue.close();
  await schedulerQueue.close();
  await bullConnection.quit();
}
```

- [ ] **Step 4: Test env para delays — modificar `packages/backend/vitest.config.ts`** dentro de `test.env`, agregar:

```ts
      INGEST_DEBOUNCE_MS: '50',
      STALE_MS: '300',
      CHANNELS_SIM: 'true',
      CHANNELS_VERIFY_SIGNATURE: 'false',
```

- [ ] **Step 5: Typecheck**

Run: `pnpm --filter @pys/backend typecheck`
Expected: sin errores.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/core/config.ts packages/backend/src/core/queue.ts packages/backend/package.json packages/backend/vitest.config.ts pnpm-lock.yaml
git commit -m "feat(backend): BullMQ (colas ingest/outbound/scheduler) + config de canales"
```

---

### Task A2: Columna `last_bot_step_at` + migración

**Files:**
- Modify: `packages/backend/src/db/schema.ts` (tabla `conversations`)

- [ ] **Step 1: Agregar la columna** en la definición de `conversations` (tras `closedAt`):

```ts
  lastBotStepAt: timestamp('last_bot_step_at', { withTimezone: true }),
```

- [ ] **Step 2: Generar y aplicar la migración**

Run:
```bash
pnpm --filter @pys/backend db:generate
pnpm --filter @pys/backend db:migrate
```
Expected: nueva migración `0002_*.sql` con `ALTER TABLE "conversations" ADD COLUMN "last_bot_step_at"`; `migrations applied`.

- [ ] **Step 3: Verificar**

Run: `docker compose exec -T db psql -U pys -d pys -c "\d conversations" | grep last_bot_step_at`
Expected: la columna aparece.

- [ ] **Step 4: Commit**

```bash
git add packages/backend/src/db/schema.ts packages/backend/drizzle
git commit -m "feat(backend): columna conversations.last_bot_step_at"
```

---

## Phase B — Capa de canales

### Task B1: Tipos, firma, registry y sim-transport

**Files:**
- Create: `packages/backend/src/channels/types.ts`
- Create: `packages/backend/src/channels/signature.ts`
- Create: `packages/backend/src/channels/sim-transport.ts`
- Create: `packages/backend/src/channels/registry.ts`
- Test: `packages/backend/test/signature.test.ts`

- [ ] **Step 1: `src/channels/types.ts`**

```ts
import type { Channel, MsgType } from '@pys/shared';

export interface NormalizedInbound {
  channel: Channel;
  externalUserId: string;
  handle: string | null;
  providerMessageId: string;
  timestamp: number;
  type: MsgType;
  text: string | null;
  mediaUrl: string | null;
}
export interface OutboundMessage { channel: Channel; externalUserId: string; text: string; }
export interface SendResult { providerMessageId: string | null; ok: boolean; error?: string }
export interface WebhookReq { body: unknown; headers: Record<string, string | undefined> }
export interface ChannelAdapter {
  channel: Channel;
  verify(query: Record<string, string | undefined>): { ok: boolean; challenge?: string };
  parseWebhook(req: WebhookReq): NormalizedInbound[];
  send(msg: OutboundMessage): Promise<SendResult>;
}
```

- [ ] **Step 2: Write the failing test — `test/signature.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { verifyMetaSignature } from '../src/channels/signature.js';

describe('verifyMetaSignature', () => {
  const secret = 'app-secret';
  const raw = Buffer.from(JSON.stringify({ a: 1 }));
  const good = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  it('acepta firma válida', () => { expect(verifyMetaSignature(raw, good, secret)).toBe(true); });
  it('rechaza firma inválida', () => { expect(verifyMetaSignature(raw, 'sha256=deadbeef', secret)).toBe(false); });
  it('rechaza header ausente', () => { expect(verifyMetaSignature(raw, undefined, secret)).toBe(false); });
});
```

- [ ] **Step 3: Run test** — Expected: FAIL (módulo inexistente).

- [ ] **Step 4: `src/channels/signature.ts`**

```ts
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyMetaSignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (!header || !header.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  const got = header.slice('sha256='.length);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(got, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
```

- [ ] **Step 5: Run test** — Expected: PASS (3 tests).

- [ ] **Step 6: `src/channels/sim-transport.ts`**

```ts
import type { OutboundMessage, SendResult } from './types.js';

let counter = 0;
export async function simSend(_msg: OutboundMessage): Promise<SendResult> {
  counter += 1;
  return { ok: true, providerMessageId: `sim-${counter}` };
}
```

- [ ] **Step 7: `src/channels/registry.ts`** (los adapters se crean en B2–B4; este archivo se completa cuando existan — por ahora referencia las funciones que crearemos)

```ts
import type { Channel } from '@pys/shared';
import type { ChannelAdapter } from './types.js';
import { whatsappAdapter } from './whatsapp.js';
import { messengerAdapter } from './messenger.js';
import { instagramAdapter } from './instagram.js';
import { tiktokAdapter } from './tiktok.js';

const ADAPTERS: Record<Channel, ChannelAdapter> = {
  whatsapp: whatsappAdapter,
  messenger: messengerAdapter,
  instagram: instagramAdapter,
  tiktok: tiktokAdapter,
};
export function getAdapter(channel: Channel): ChannelAdapter { return ADAPTERS[channel]; }
```

NOTE: `registry.ts` no compila hasta que existan los 4 adapters (B2–B4). NO ejecutes typecheck ni commitees el registry todavía: dejá el archivo creado y commiteá solo types/signature/sim-transport en este task. El registry se valida al final de B4.

- [ ] **Step 8: Typecheck parcial** — solo de los archivos sin el registry: temporalmente NO importes registry desde ningún lado. Run: `pnpm --filter @pys/backend test signature` → PASS.

- [ ] **Step 9: Commit**

```bash
git add packages/backend/src/channels/types.ts packages/backend/src/channels/signature.ts packages/backend/src/channels/sim-transport.ts packages/backend/src/channels/registry.ts packages/backend/test/signature.test.ts
git commit -m "feat(channels): tipos, verificación de firma Meta, sim-transport y registry"
```

---

### Task B2: Adapter WhatsApp

**Files:**
- Create: `packages/backend/src/channels/whatsapp.ts`
- Create: `packages/backend/test/fixtures/whatsapp.json`
- Test: `packages/backend/test/whatsapp.adapter.test.ts`

- [ ] **Step 1: Fixture `test/fixtures/whatsapp.json`** (forma real Meta Cloud)

```json
{
  "object": "whatsapp_business_account",
  "entry": [{
    "id": "WABA_ID",
    "changes": [{
      "field": "messages",
      "value": {
        "messaging_product": "whatsapp",
        "contacts": [{ "profile": { "name": "María González" }, "wa_id": "5491150000001" }],
        "messages": [{
          "from": "5491150000001",
          "id": "wamid.HBgABC123",
          "timestamp": "1780000000",
          "type": "text",
          "text": { "body": "Tuve un accidente de tránsito" }
        }]
      }
    }]
  }]
}
```

- [ ] **Step 2: Write the failing test — `test/whatsapp.adapter.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import fixture from './fixtures/whatsapp.json' assert { type: 'json' };
import { whatsappAdapter } from '../src/channels/whatsapp.js';

describe('whatsappAdapter', () => {
  it('parsea un mensaje de texto', () => {
    const out = whatsappAdapter.parseWebhook({ body: fixture, headers: {} });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      channel: 'whatsapp', externalUserId: '5491150000001', handle: 'María González',
      providerMessageId: 'wamid.HBgABC123', type: 'text', text: 'Tuve un accidente de tránsito',
    });
  });
  it('verify devuelve el challenge con token correcto', () => {
    const r = whatsappAdapter.verify({ 'hub.mode': 'subscribe', 'hub.verify_token': 'dev-verify-token', 'hub.challenge': '12345' });
    expect(r).toEqual({ ok: true, challenge: '12345' });
  });
  it('verify rechaza token incorrecto', () => {
    expect(whatsappAdapter.verify({ 'hub.mode': 'subscribe', 'hub.verify_token': 'malo', 'hub.challenge': '1' }).ok).toBe(false);
  });
});
```

- [ ] **Step 3: Run test** — Expected: FAIL.

- [ ] **Step 4: `src/channels/whatsapp.ts`**

```ts
import type { ChannelAdapter, NormalizedInbound, OutboundMessage, SendResult, WebhookReq } from './types.js';
import type { MsgType } from '@pys/shared';
import { config } from '../core/config.js';
import { simSend } from './sim-transport.js';

const TYPE_MAP: Record<string, MsgType> = { text: 'text', audio: 'audio', image: 'image', document: 'file', video: 'file', sticker: 'image' };

interface WaMessage { from: string; id: string; timestamp: string; type: string; text?: { body: string }; image?: { id: string; caption?: string }; audio?: { id: string }; document?: { id: string; caption?: string } }
interface WaValue { contacts?: { profile?: { name?: string }; wa_id: string }[]; messages?: WaMessage[] }
interface WaBody { entry?: { changes?: { value?: WaValue }[] }[] }

export const whatsappAdapter: ChannelAdapter = {
  channel: 'whatsapp',
  verify(query) {
    if (query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === config.metaVerifyToken) {
      return { ok: true, challenge: query['hub.challenge'] };
    }
    return { ok: false };
  },
  parseWebhook(req: WebhookReq): NormalizedInbound[] {
    const body = req.body as WaBody;
    const out: NormalizedInbound[] = [];
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        const nameByWaId = new Map((value?.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? null]));
        for (const m of value?.messages ?? []) {
          const type = TYPE_MAP[m.type] ?? 'text';
          const text = m.text?.body ?? m.image?.caption ?? m.document?.caption ?? null;
          const mediaId = m.image?.id ?? m.audio?.id ?? m.document?.id ?? null;
          out.push({
            channel: 'whatsapp', externalUserId: m.from, handle: nameByWaId.get(m.from) ?? null,
            providerMessageId: m.id, timestamp: Number(m.timestamp) * 1000, type,
            text, mediaUrl: mediaId,
          });
        }
      }
    }
    return out;
  },
  async send(msg: OutboundMessage): Promise<SendResult> {
    if (config.channelsSim) return simSend(msg);
    // Producción (requiere credenciales): POST a Graph API.
    try {
      const res = await fetch(`https://graph.facebook.com/v20.0/${process.env.WA_PHONE_ID}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.WA_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: msg.externalUserId, type: 'text', text: { body: msg.text } }),
      });
      const json = (await res.json()) as { messages?: { id: string }[] };
      return { ok: res.ok, providerMessageId: json.messages?.[0]?.id ?? null };
    } catch (e) {
      return { ok: false, providerMessageId: null, error: (e as Error).message };
    }
  },
};
```

- [ ] **Step 5: Run test** — Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/channels/whatsapp.ts packages/backend/test/fixtures/whatsapp.json packages/backend/test/whatsapp.adapter.test.ts
git commit -m "feat(channels): adapter WhatsApp (parse + verify + send)"
```

---

### Task B3: Adapters Messenger e Instagram

**Files:**
- Create: `packages/backend/src/channels/messenger.ts`
- Create: `packages/backend/src/channels/instagram.ts`
- Create: `packages/backend/test/fixtures/messenger.json`
- Create: `packages/backend/test/fixtures/instagram.json`
- Test: `packages/backend/test/meta.adapters.test.ts`

- [ ] **Step 1: Fixtures** — `test/fixtures/messenger.json`:

```json
{ "object": "page", "entry": [{ "id": "PAGE_ID", "messaging": [{ "sender": { "id": "msgr-user-1" }, "recipient": { "id": "PAGE_ID" }, "timestamp": 1780000000000, "message": { "mid": "mid.msgr.1", "text": "Me despidieron sin causa" } }] }] }
```

`test/fixtures/instagram.json`:

```json
{ "object": "instagram", "entry": [{ "id": "IG_ID", "messaging": [{ "sender": { "id": "ig-user-1" }, "recipient": { "id": "IG_ID" }, "timestamp": 1780000000000, "message": { "mid": "mid.ig.1", "text": "Consulta por jubilación" } }] }] }
```

- [ ] **Step 2: Write the failing test — `test/meta.adapters.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import msgr from './fixtures/messenger.json' assert { type: 'json' };
import ig from './fixtures/instagram.json' assert { type: 'json' };
import { messengerAdapter } from '../src/channels/messenger.js';
import { instagramAdapter } from '../src/channels/instagram.js';

describe('meta adapters (messaging[])', () => {
  it('messenger parsea', () => {
    const out = messengerAdapter.parseWebhook({ body: msgr, headers: {} });
    expect(out[0]).toMatchObject({ channel: 'messenger', externalUserId: 'msgr-user-1', providerMessageId: 'mid.msgr.1', text: 'Me despidieron sin causa', type: 'text' });
  });
  it('instagram parsea', () => {
    const out = instagramAdapter.parseWebhook({ body: ig, headers: {} });
    expect(out[0]).toMatchObject({ channel: 'instagram', externalUserId: 'ig-user-1', providerMessageId: 'mid.ig.1', text: 'Consulta por jubilación', type: 'text' });
  });
});
```

- [ ] **Step 3: Run test** — Expected: FAIL.

- [ ] **Step 4: Crear un helper compartido y los dos adapters.** `src/channels/meta-messaging.ts`:

```ts
import type { Channel } from '@pys/shared';
import type { ChannelAdapter, NormalizedInbound, OutboundMessage, SendResult, WebhookReq } from './types.js';
import { config } from '../core/config.js';
import { simSend } from './sim-transport.js';

interface MetaMsg { sender: { id: string }; timestamp: number; message?: { mid: string; text?: string; attachments?: { type: string; payload?: { url?: string } }[] } }
interface MetaBody { entry?: { messaging?: MetaMsg[] }[] }

export function makeMetaAdapter(channel: Channel): ChannelAdapter {
  return {
    channel,
    verify(query) {
      if (query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === config.metaVerifyToken) return { ok: true, challenge: query['hub.challenge'] };
      return { ok: false };
    },
    parseWebhook(req: WebhookReq): NormalizedInbound[] {
      const body = req.body as MetaBody;
      const out: NormalizedInbound[] = [];
      for (const entry of body.entry ?? []) {
        for (const m of entry.messaging ?? []) {
          if (!m.message) continue;
          const att = m.message.attachments?.[0];
          const type = att ? (att.type === 'image' ? 'image' : att.type === 'audio' ? 'audio' : 'file') : 'text';
          out.push({
            channel, externalUserId: m.sender.id, handle: null, providerMessageId: m.message.mid,
            timestamp: m.timestamp, type, text: m.message.text ?? null, mediaUrl: att?.payload?.url ?? null,
          });
        }
      }
      return out;
    },
    async send(msg: OutboundMessage): Promise<SendResult> {
      if (config.channelsSim) return simSend(msg);
      try {
        const res = await fetch(`https://graph.facebook.com/v20.0/me/messages?access_token=${process.env.META_PAGE_TOKEN}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ recipient: { id: msg.externalUserId }, message: { text: msg.text } }),
        });
        const json = (await res.json()) as { message_id?: string };
        return { ok: res.ok, providerMessageId: json.message_id ?? null };
      } catch (e) { return { ok: false, providerMessageId: null, error: (e as Error).message }; }
    },
  };
}
```

`src/channels/messenger.ts`:
```ts
import { makeMetaAdapter } from './meta-messaging.js';
export const messengerAdapter = makeMetaAdapter('messenger');
```

`src/channels/instagram.ts`:
```ts
import { makeMetaAdapter } from './meta-messaging.js';
export const instagramAdapter = makeMetaAdapter('instagram');
```

- [ ] **Step 5: Run test** — Expected: PASS (2 tests).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/channels/meta-messaging.ts packages/backend/src/channels/messenger.ts packages/backend/src/channels/instagram.ts packages/backend/test/fixtures/messenger.json packages/backend/test/fixtures/instagram.json packages/backend/test/meta.adapters.test.ts
git commit -m "feat(channels): adapters Messenger e Instagram (Meta messaging)"
```

---

### Task B4: Adapter TikTok + validar registry

**Files:**
- Create: `packages/backend/src/channels/tiktok.ts`
- Create: `packages/backend/test/fixtures/tiktok.json`
- Test: `packages/backend/test/tiktok.adapter.test.ts`

- [ ] **Step 1: Fixture `test/fixtures/tiktok.json`** (estructura asumida contra spec; ajustable al conectar)

```json
{ "event": "message", "data": { "user": { "open_id": "tt-user-1", "nickname": "usuario_tt" }, "message": { "id": "tt-msg-1", "create_time": 1780000000, "type": "text", "content": "Tengo una multa de tránsito" } } }
```

- [ ] **Step 2: Write the failing test — `test/tiktok.adapter.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import fixture from './fixtures/tiktok.json' assert { type: 'json' };
import { tiktokAdapter } from '../src/channels/tiktok.js';
import { getAdapter } from '../src/channels/registry.js';

describe('tiktokAdapter', () => {
  it('parsea un mensaje', () => {
    const out = tiktokAdapter.parseWebhook({ body: fixture, headers: {} });
    expect(out[0]).toMatchObject({ channel: 'tiktok', externalUserId: 'tt-user-1', handle: 'usuario_tt', providerMessageId: 'tt-msg-1', text: 'Tengo una multa de tránsito', type: 'text' });
  });
  it('registry resuelve los 4 canales', () => {
    for (const ch of ['whatsapp', 'messenger', 'instagram', 'tiktok'] as const) {
      expect(getAdapter(ch).channel).toBe(ch);
    }
  });
});
```

- [ ] **Step 3: Run test** — Expected: FAIL.

- [ ] **Step 4: `src/channels/tiktok.ts`**

```ts
import type { ChannelAdapter, NormalizedInbound, OutboundMessage, SendResult, WebhookReq } from './types.js';
import type { MsgType } from '@pys/shared';
import { config } from '../core/config.js';
import { simSend } from './sim-transport.js';

interface TtBody { data?: { user?: { open_id: string; nickname?: string }; message?: { id: string; create_time: number; type: string; content: string; media_url?: string } } }
const TYPE_MAP: Record<string, MsgType> = { text: 'text', audio: 'audio', image: 'image', file: 'file' };

export const tiktokAdapter: ChannelAdapter = {
  channel: 'tiktok',
  verify(query) {
    // TikTok usa su propio challenge; placeholder hasta tener cuenta.
    return query['challenge'] ? { ok: true, challenge: query['challenge'] } : { ok: true };
  },
  parseWebhook(req: WebhookReq): NormalizedInbound[] {
    const body = req.body as TtBody;
    const m = body.data?.message;
    const u = body.data?.user;
    if (!m || !u) return [];
    return [{
      channel: 'tiktok', externalUserId: u.open_id, handle: u.nickname ?? null,
      providerMessageId: m.id, timestamp: m.create_time * 1000, type: TYPE_MAP[m.type] ?? 'text',
      text: m.content ?? null, mediaUrl: m.media_url ?? null,
    }];
  },
  async send(msg: OutboundMessage): Promise<SendResult> {
    if (config.channelsSim) return simSend(msg);
    return { ok: false, providerMessageId: null, error: 'TikTok send no implementado (sin credenciales)' };
  },
};
```

- [ ] **Step 5: Run el suite de canales completo** — ahora el registry compila.

Run: `pnpm --filter @pys/backend test adapter && pnpm --filter @pys/backend typecheck`
Expected: adapters PASS, typecheck sin errores (registry resuelve).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/channels/tiktok.ts packages/backend/test/fixtures/tiktok.json packages/backend/test/tiktok.adapter.test.ts
git commit -m "feat(channels): adapter TikTok + registry completo de los 4 canales"
```

---

## Phase C — Pipeline de ingesta

### Task C1: Webhook routes (verify + ingesta + dedup + identidad + debounce)

**Files:**
- Create: `packages/backend/src/modules/webhooks/routes.ts`
- Modify: `packages/backend/src/app.ts` (registrar)
- Test: `packages/backend/test/webhooks.routes.test.ts`

- [ ] **Step 1: Write the failing test — `test/webhooks.routes.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations, messages, channelIdentities } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import waFixture from './fixtures/whatsapp.json' assert { type: 'json' };

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await redis.flushdb(); });

describe('POST /webhooks/:channel', () => {
  it('crea contacto+identidad+conversación y persiste el mensaje', async () => {
    const res = await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(res.statusCode).toBe(200);
    const [ci] = await db.select().from(channelIdentities).where(eq(channelIdentities.externalId, '5491150000001'));
    expect(ci).toBeTruthy();
    const convs = await db.select().from(conversations);
    expect(convs).toHaveLength(1);
    const msgs = await db.select().from(messages);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.direction).toBe('inbound');
  });
  it('dedup: el mismo providerMessageId dos veces = un solo mensaje', async () => {
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(await db.select().from(messages)).toHaveLength(1);
  });
  it('GET verify devuelve el challenge', async () => {
    const res = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=dev-verify-token&hub.challenge=42' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('42');
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/modules/webhooks/routes.ts`**

```ts
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { CHANNELS, type Channel } from '@pys/shared';
import { db } from '../../db/client.js';
import { contacts, channelIdentities, conversations, messages } from '../../db/schema.js';
import { redis } from '../../core/redis.js';
import { bus } from '../../core/events.js';
import { config } from '../../core/config.js';
import { getAdapter } from '../../channels/registry.js';
import { verifyMetaSignature } from '../../channels/signature.js';
import type { NormalizedInbound } from '../../channels/types.js';
import { scheduleFlush } from '../../core/queue.js';
import { cancelStale } from '../../engine/scheduler.js';

declare module 'fastify' { interface FastifyRequest { rawBody?: Buffer } }

function isChannel(s: string): s is Channel { return (CHANNELS as readonly string[]).includes(s); }

async function resolveConversation(inb: NormalizedInbound) {
  let [ci] = await db.select().from(channelIdentities)
    .where(and(eq(channelIdentities.channel, inb.channel), eq(channelIdentities.externalId, inb.externalUserId)));
  if (!ci) {
    const [c] = await db.insert(contacts).values({ displayName: inb.handle ?? inb.externalUserId }).returning();
    [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: inb.channel, externalId: inb.externalUserId, handle: inb.handle }).returning();
  }
  let [conv] = await db.select().from(conversations)
    .where(and(eq(conversations.channelIdentityId, ci!.id), eq(conversations.channel, inb.channel)));
  if (!conv) {
    [conv] = await db.insert(conversations).values({ contactId: ci!.contactId, channelIdentityId: ci!.id, channel: inb.channel, status: 'bot', state: 'nuevo' }).returning();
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
    const r = getAdapter(channel).verify(req.query as Record<string, string | undefined>);
    if (!r.ok) return reply.code(403).send({ error: 'verify falló' });
    return reply.code(200).send(r.challenge ?? '');
  });

  app.post('/webhooks/:channel', async (req, reply) => {
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) return reply.code(404).send({ error: 'canal inválido' });
    const adapter = getAdapter(channel);
    if (config.channelsVerifySignature) {
      const ok = verifyMetaSignature(req.rawBody ?? Buffer.alloc(0), req.headers['x-hub-signature-256'] as string | undefined, config.metaAppSecret);
      if (!ok) return reply.code(401).send({ error: 'firma inválida' });
    }
    const inbound = adapter.parseWebhook({ body: req.body, headers: req.headers as Record<string, string | undefined> });
    for (const inb of inbound) {
      const dedupKey = `dedup:${inb.channel}:${inb.providerMessageId}`;
      const fresh = await redis.set(dedupKey, '1', 'EX', 86400, 'NX');
      if (fresh === null) continue;
      const conv = await resolveConversation(inb);
      const [m] = await db.insert(messages).values({
        conversationId: conv.id, direction: 'inbound', type: inb.type, body: inb.text ?? '',
        mediaUrl: inb.mediaUrl, externalId: inb.providerMessageId, status: 'received',
      }).returning();
      await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conv.id));
      bus.publish({ type: 'message:new', conversationId: conv.id, message: m as never });
      await cancelStale(conv.id);
      if (conv.status === 'bot') await scheduleFlush(conv.id);
    }
    return reply.code(200).send({ ok: true });
  });
}
```

NOTE: este task importa `cancelStale` de `engine/scheduler.js`, que se crea en Task D3. Para que C1 compile y testee ANTES de D3, creá un stub temporal de scheduler ahora: ver Step 4.

- [ ] **Step 4: Stub temporal de scheduler para no romper el orden — crear `src/engine/scheduler.ts` mínimo** (se completa en D3):

```ts
export async function scheduleStale(_convId: string): Promise<void> {}
export async function cancelStale(_convId: string): Promise<void> {}
```

(D3 reemplaza el cuerpo de estas funciones; las firmas no cambian.)

- [ ] **Step 5: Registrar en `src/app.ts`** — import + registro tras las demás rutas:

```ts
import { webhookRoutes } from './modules/webhooks/routes.js';
await app.register(webhookRoutes);
```

- [ ] **Step 6: Run test** — Expected: PASS (3 tests). (El debounce encola un job real en Redis; no hay worker corriendo en este test, así que el job queda pendiente — no afecta las aserciones.)

- [ ] **Step 7: Commit**

```bash
git add packages/backend/src/modules/webhooks packages/backend/src/engine/scheduler.ts packages/backend/src/app.ts packages/backend/test/webhooks.routes.test.ts
git commit -m "feat(backend): ingesta de webhooks (verify, dedup, identidad, debounce)"
```

---

## Phase D — Motor de estado

### Task D1: Máquina de transiciones

**Files:**
- Create: `packages/backend/src/engine/machine.ts`
- Test: `packages/backend/test/machine.test.ts`

- [ ] **Step 1: Write the failing test — `test/machine.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { canTransition } from '../src/engine/machine.js';

describe('canTransition', () => {
  it('permite transiciones válidas', () => {
    expect(canTransition('nuevo', 'calificando')).toBe(true);
    expect(canTransition('calificando', 'viable')).toBe(true);
    expect(canTransition('viable', 'agendando')).toBe(true);
    expect(canTransition('seguimiento', 'calificando')).toBe(true);
  });
  it('permite ir a estancada desde cualquier estado activo', () => {
    expect(canTransition('nuevo', 'estancada')).toBe(true);
    expect(canTransition('viable', 'estancada')).toBe(true);
  });
  it('rechaza transiciones inválidas', () => {
    expect(canTransition('nuevo', 'agendando')).toBe(false);
    expect(canTransition('estancada', 'viable')).toBe(false);
  });
  it('permite no-op (mismo estado)', () => { expect(canTransition('viable', 'viable')).toBe(true); });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/engine/machine.ts`**

```ts
import type { ConvState } from '@pys/shared';

const EDGES: Record<ConvState, ConvState[]> = {
  nuevo: ['calificando', 'estancada'],
  calificando: ['viable', 'no_viable', 'seguimiento', 'estancada'],
  viable: ['agendando', 'estancada'],
  no_viable: ['estancada'],
  agendando: ['estancada'],
  seguimiento: ['calificando', 'estancada'],
  estancada: [],
};

export function canTransition(from: ConvState, to: ConvState): boolean {
  if (from === to) return true;
  return EDGES[from]?.includes(to) ?? false;
}
```

- [ ] **Step 4: Run test** — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/engine/machine.ts packages/backend/test/machine.test.ts
git commit -m "feat(engine): máquina de transiciones de estado (canTransition)"
```

---

### Task D2: Interfaz Policy + política stub determinista

**Files:**
- Create: `packages/backend/src/engine/policy.ts`
- Create: `packages/backend/src/engine/stub-policy.ts`
- Test: `packages/backend/test/stub-policy.test.ts`

- [ ] **Step 1: `src/engine/policy.ts`**

```ts
import type { Conversation, Message, ConvState, Materia, Viabilidad, FollowUp } from '@pys/shared';

export interface PolicyContext { conversation: Conversation; newMessages: Message[]; }
export type Action =
  | { kind: 'reply'; text: string }
  | { kind: 'setState'; state: ConvState }
  | { kind: 'setMateria'; materia: Materia }
  | { kind: 'setViabilidad'; viabilidad: Viabilidad }
  | { kind: 'setFollowUp'; followUp: FollowUp }
  | { kind: 'handoff'; reason: string }
  | { kind: 'close' };
export interface PolicyDecision { actions: Action[]; }
export interface Policy { decide(ctx: PolicyContext): Promise<PolicyDecision>; }
```

- [ ] **Step 2: Write the failing test — `test/stub-policy.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { stubPolicy } from '../src/engine/stub-policy.js';
import type { Conversation, Message } from '@pys/shared';

function conv(p: Partial<Conversation>): Conversation {
  return { id: 'c1', contactId: 'k1', channelIdentityId: 'i1', channel: 'whatsapp', status: 'bot', state: 'nuevo', materia: null, viabilidad: null, followUp: null, assignedAgentId: null, lastMessageAt: '', createdAt: '', closedAt: null, ...p } as Conversation;
}
function msg(body: string): Message {
  return { id: 'm', conversationId: 'c1', direction: 'inbound', type: 'text', body, mediaUrl: null, externalId: null, status: 'received', senderAgentId: null, createdAt: '' } as Message;
}

describe('stubPolicy', () => {
  it('en nuevo saluda y pasa a calificando', async () => {
    const d = await stubPolicy.decide({ conversation: conv({ state: 'nuevo' }), newMessages: [msg('hola')] });
    expect(d.actions.some((a) => a.kind === 'reply')).toBe(true);
    expect(d.actions).toContainEqual({ kind: 'setState', state: 'calificando' });
  });
  it('detecta materia tránsito y marca viable', async () => {
    const d = await stubPolicy.decide({ conversation: conv({ state: 'calificando' }), newMessages: [msg('tuve un accidente de tránsito')] });
    expect(d.actions).toContainEqual({ kind: 'setMateria', materia: 'transito' });
    expect(d.actions).toContainEqual({ kind: 'setState', state: 'viable' });
  });
  it('rechazo en calificando cierra', async () => {
    const d = await stubPolicy.decide({ conversation: conv({ state: 'calificando' }), newMessages: [msg('no gracias')] });
    expect(d.actions).toContainEqual({ kind: 'setFollowUp', followUp: 'rechazo' });
    expect(d.actions).toContainEqual({ kind: 'close' });
  });
  it('afirmación en viable hace handoff y pasa a agendando', async () => {
    const d = await stubPolicy.decide({ conversation: conv({ state: 'viable' }), newMessages: [msg('sí, quiero una cita')] });
    expect(d.actions).toContainEqual({ kind: 'setState', state: 'agendando' });
    expect(d.actions.some((a) => a.kind === 'handoff')).toBe(true);
  });
});
```

- [ ] **Step 3: Run test** — Expected: FAIL.

- [ ] **Step 4: Implement `src/engine/stub-policy.ts`**

```ts
import type { Materia } from '@pys/shared';
import type { Policy, PolicyContext, PolicyDecision, Action } from './policy.js';

const MATERIA_KW: [RegExp, Materia][] = [
  [/jubilaci|anses|moratoria/i, 'jubilaciones'],
  [/pensi[oó]n/i, 'pension'],
  [/\bart\b|riesgo.*trabajo|accidente.*laboral/i, 'art'],
  [/despid|indemniza|me echaron/i, 'despidos'],
  [/accidente|choque|tr[aá]nsito|me chocaron|siniestro/i, 'transito'],
  [/multa/i, 'multas'],
  [/veraz|nosis|deuda|informe.*crediticio/i, 'veraz'],
];
const HOSTIL = /idiota|estafa|garca|forro|basura|chorr/i;
const RECHAZO = /no me interesa|no gracias|^no\b|d[ée]jenme|ya lo resolv|ya resolv/i;
const AFIRMA = /\bs[ií]\b|dale|quiero|obvio|coordin|turno|cita|me interesa/i;

function detectMateria(text: string): Materia | null {
  for (const [re, m] of MATERIA_KW) if (re.test(text)) return m;
  return null;
}

export const stubPolicy: Policy = {
  async decide(ctx: PolicyContext): Promise<PolicyDecision> {
    const text = ctx.newMessages.map((m) => m.body).join(' ').toLowerCase();
    const actions: Action[] = [];
    const state = ctx.conversation.state;

    if (HOSTIL.test(text)) {
      actions.push({ kind: 'setFollowUp', followUp: 'hostil' }, { kind: 'reply', text: 'Entiendo. Cerramos la conversación. Si necesitás ayuda, escribinos cuando quieras.' }, { kind: 'close' });
      return { actions };
    }

    if (state === 'nuevo') {
      actions.push({ kind: 'reply', text: 'Hola, soy el asistente de Prats & Simon Abogados. Contame brevemente tu consulta y te ayudo.' }, { kind: 'setState', state: 'calificando' });
      return { actions };
    }

    if (state === 'calificando') {
      if (RECHAZO.test(text)) {
        actions.push({ kind: 'setFollowUp', followUp: 'rechazo' }, { kind: 'reply', text: 'Sin problema, gracias por escribirnos. Quedamos a disposición.' }, { kind: 'close' });
        return { actions };
      }
      const materia = detectMateria(text);
      if (materia) {
        actions.push(
          { kind: 'setMateria', materia },
          { kind: 'setViabilidad', viabilidad: 'media' },
          { kind: 'setFollowUp', followUp: 'interesado' },
          { kind: 'setState', state: 'viable' },
          { kind: 'reply', text: `Tu caso de ${materia} parece viable. ¿Querés que coordinemos una cita con un asesor?` },
        );
        return { actions };
      }
      actions.push({ kind: 'reply', text: '¿Podés contarme un poco más para entender tu caso?' });
      return { actions };
    }

    if (state === 'viable') {
      if (AFIRMA.test(text)) {
        actions.push({ kind: 'setState', state: 'agendando' }, { kind: 'handoff', reason: 'cliente listo para agendar' }, { kind: 'reply', text: 'Perfecto, te paso con un asesor para coordinar el turno.' });
        return { actions };
      }
      if (RECHAZO.test(text)) {
        actions.push({ kind: 'setFollowUp', followUp: 'rechazo' }, { kind: 'reply', text: 'Entendido, quedamos a disposición.' }, { kind: 'close' });
        return { actions };
      }
      actions.push({ kind: 'reply', text: '¿Querés que coordinemos una cita? Respondé sí o no.' });
      return { actions };
    }

    return { actions };
  },
};
```

- [ ] **Step 5: Run test** — Expected: PASS (4 tests).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/engine/policy.ts packages/backend/src/engine/stub-policy.ts packages/backend/test/stub-policy.test.ts
git commit -m "feat(engine): interfaz Policy + política stub determinista por reglas"
```

---

### Task D3: Scheduler (scheduleStale/cancelStale)

**Files:**
- Modify: `packages/backend/src/engine/scheduler.ts` (reemplaza el stub de C1)
- Test: `packages/backend/test/scheduler.test.ts`

- [ ] **Step 1: Write the failing test — `test/scheduler.test.ts`**

```ts
import { describe, it, expect, afterAll } from 'vitest';
import { schedulerQueue, closeQueues } from '../src/core/queue.js';
import { scheduleStale, cancelStale } from '../src/engine/scheduler.js';

afterAll(async () => { await closeQueues(); });

describe('scheduler', () => {
  it('scheduleStale agrega un job demorado con jobId estable', async () => {
    await scheduleStale('conv-A');
    const job = await schedulerQueue.getJob('stale:conv-A');
    expect(job).toBeTruthy();
    await cancelStale('conv-A');
    expect(await schedulerQueue.getJob('stale:conv-A')).toBeFalsy();
  });
  it('scheduleStale dos veces no duplica', async () => {
    await scheduleStale('conv-B');
    await scheduleStale('conv-B');
    const job = await schedulerQueue.getJob('stale:conv-B');
    expect(job).toBeTruthy();
    await cancelStale('conv-B');
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL (las funciones son no-op stubs de C1).

- [ ] **Step 3: Implement `src/engine/scheduler.ts`** (reemplaza el archivo entero)

```ts
import { schedulerQueue } from '../core/queue.js';
import { config } from '../core/config.js';

export async function scheduleStale(convId: string): Promise<void> {
  const jobId = `stale:${convId}`;
  await schedulerQueue.remove(jobId).catch(() => {});
  await schedulerQueue.add('stale', { convId }, { jobId, delay: config.staleMs, removeOnComplete: true, removeOnFail: true });
}

export async function cancelStale(convId: string): Promise<void> {
  await schedulerQueue.remove(`stale:${convId}`).catch(() => {});
}
```

- [ ] **Step 4: Run test** — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/engine/scheduler.ts packages/backend/test/scheduler.test.ts
git commit -m "feat(engine): scheduler de jobs demorados (scheduleStale/cancelStale)"
```

---

### Task D4: Processor (un paso del motor)

**Files:**
- Create: `packages/backend/src/engine/processor.ts`
- Test: `packages/backend/test/processor.test.ts`

- [ ] **Step 1: Write the failing test — `test/processor.test.ts`**

```ts
import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/client.js';
import { contacts, channelIdentities, conversations, messages } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { step } from '../src/engine/processor.js';

afterAll(async () => { await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); });

async function seedConv(state: 'nuevo' | 'calificando' = 'nuevo', inbound = 'hola') {
  const [c] = await db.insert(contacts).values({ displayName: 'María' }).returning();
  const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
  const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp', status: 'bot', state }).returning();
  await db.insert(messages).values({ conversationId: conv!.id, direction: 'inbound', type: 'text', body: inbound, status: 'received' });
  return conv!.id;
}

describe('processor.step', () => {
  it('en nuevo responde y avanza a calificando', async () => {
    const id = await seedConv('nuevo', 'hola');
    await step(id);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
    expect(conv!.state).toBe('calificando');
    expect(conv!.lastBotStepAt).toBeTruthy();
    const out = await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'));
    expect(out.length).toBeGreaterThan(0);
  });
  it('detecta materia y marca viable', async () => {
    const id = await seedConv('calificando', 'tuve un accidente de tránsito');
    await step(id);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
    expect(conv!.materia).toBe('transito');
    expect(conv!.state).toBe('viable');
  });
  it('no procesa si la conversación está en manos de un humano', async () => {
    const id = await seedConv('calificando', 'hola');
    await db.update(conversations).set({ status: 'abierta_humano' }).where(eq(conversations.id, id));
    await step(id);
    const out = await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'));
    expect(out).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/engine/processor.ts`**

```ts
import { and, asc, eq, gt } from 'drizzle-orm';
import type { Conversation as ConvDTO, Message as MsgDTO } from '@pys/shared';
import { db } from '../db/client.js';
import { conversations, messages, channelIdentities } from '../db/schema.js';
import { bus } from '../core/events.js';
import { enqueueOutbound } from '../core/queue.js';
import { canTransition } from './machine.js';
import { stubPolicy } from './stub-policy.js';
import type { Policy } from './policy.js';
import { scheduleStale } from './scheduler.js';

function toDto(c: typeof conversations.$inferSelect): ConvDTO {
  return {
    id: c.id, contactId: c.contactId, channelIdentityId: c.channelIdentityId, channel: c.channel,
    status: c.status, state: c.state, materia: c.materia, viabilidad: c.viabilidad, followUp: c.followUp,
    assignedAgentId: c.assignedAgentId, lastMessageAt: c.lastMessageAt.toISOString(),
    createdAt: c.createdAt.toISOString(), closedAt: c.closedAt?.toISOString() ?? null,
  };
}
function msgDto(m: typeof messages.$inferSelect): MsgDTO {
  return {
    id: m.id, conversationId: m.conversationId, direction: m.direction, type: m.type, body: m.body,
    mediaUrl: m.mediaUrl, externalId: m.externalId, status: m.status, senderAgentId: m.senderAgentId,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function step(convId: string, policy: Policy = stubPolicy): Promise<void> {
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, convId));
  if (!conv || conv.status !== 'bot') return;
  const since = conv.lastBotStepAt ?? new Date(0);
  const newMsgs = await db.select().from(messages)
    .where(and(eq(messages.conversationId, convId), eq(messages.direction, 'inbound'), gt(messages.createdAt, since)))
    .orderBy(asc(messages.createdAt));
  if (newMsgs.length === 0) return;

  const decision = await policy.decide({ conversation: toDto(conv), newMessages: newMsgs.map(msgDto) });

  const patch: Partial<typeof conversations.$inferInsert> = { lastBotStepAt: new Date() };
  let didReply = false;

  for (const a of decision.actions) {
    switch (a.kind) {
      case 'reply': {
        const [out] = await db.insert(messages).values({ conversationId: convId, direction: 'outbound_bot', type: 'text', body: a.text, status: 'sent' }).returning();
        const [ci] = await db.select().from(channelIdentities).where(eq(channelIdentities.id, conv.channelIdentityId));
        await enqueueOutbound({ messageId: out!.id, channel: conv.channel, externalUserId: ci!.externalId, text: a.text });
        bus.publish({ type: 'message:new', conversationId: convId, message: out as never });
        didReply = true;
        break;
      }
      case 'setState': if (canTransition(conv.state, a.state)) patch.state = a.state; break;
      case 'setMateria': patch.materia = a.materia; break;
      case 'setViabilidad': patch.viabilidad = a.viabilidad; break;
      case 'setFollowUp': patch.followUp = a.followUp; break;
      case 'handoff': patch.status = 'abierta_humano'; break;
      case 'close': patch.status = 'cerrada'; patch.closedAt = new Date(); break;
    }
  }

  await db.update(conversations).set(patch).where(eq(conversations.id, convId));
  if (didReply) await scheduleStale(convId);
  const [updated] = await db.select().from(conversations).where(eq(conversations.id, convId));
  if (updated) bus.publish({ type: 'conversation:updated', conversation: updated as never });
}
```

- [ ] **Step 4: Run test** — Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/engine/processor.ts packages/backend/test/processor.test.ts
git commit -m "feat(engine): processor.step (aplica decisiones de la política y persiste)"
```

---

## Phase E — Workers

### Task E1: Workers (ingest, outbound, scheduler)

**Files:**
- Create: `packages/backend/src/workers/runtime.ts`
- Create: `packages/backend/src/workers/main.ts`
- Modify: `packages/backend/package.json` (script `worker`)
- Test: `packages/backend/test/workers.test.ts`

- [ ] **Step 1: Write the failing test — `test/workers.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/client.js';
import { contacts, channelIdentities, conversations, messages } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { outboundQueue, schedulerQueue, closeQueues } from '../src/core/queue.js';
import { startWorkers, stopWorkers } from '../src/workers/runtime.js';

let workers: Awaited<ReturnType<typeof startWorkers>>;
beforeAll(() => { workers = startWorkers(); });
afterAll(async () => { await stopWorkers(workers); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await redis.flushdb(); });

async function seedOutbound() {
  const [c] = await db.insert(contacts).values({ displayName: 'M' }).returning();
  const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
  const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();
  const [m] = await db.insert(messages).values({ conversationId: conv!.id, direction: 'outbound_bot', type: 'text', body: 'hola', status: 'sent' }).returning();
  return { convId: conv!.id, messageId: m!.id };
}
function waitFor(fn: () => Promise<boolean>, ms = 4000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const t = setInterval(async () => {
      if (await fn()) { clearInterval(t); resolve(); }
      else if (Date.now() - start > ms) { clearInterval(t); reject(new Error('timeout')); }
    }, 50);
  });
}

describe('workers', () => {
  it('outbound worker marca el mensaje delivered (sim transport)', async () => {
    const { messageId } = await seedOutbound();
    await outboundQueue.add('send', { messageId, channel: 'whatsapp', externalUserId: 'wa-1', text: 'hola' }, { attempts: 1 });
    await waitFor(async () => {
      const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
      return m?.status === 'delivered';
    });
    const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
    expect(m!.status).toBe('delivered');
  });
  it('scheduler worker marca estancada al disparar el job', async () => {
    const { convId } = await seedOutbound();
    await schedulerQueue.add('stale', { convId }, { delay: 50 });
    await waitFor(async () => {
      const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
      return c?.state === 'estancada';
    });
    const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
    expect(c!.state).toBe('estancada');
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/workers/runtime.ts`**

```ts
import { Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import { bullConnection } from '../core/queue.js';
import { db } from '../db/client.js';
import { conversations, messages } from '../db/schema.js';
import { bus } from '../core/events.js';
import { step } from '../engine/processor.js';
import { getAdapter } from '../channels/registry.js';
import type { Channel } from '@pys/shared';

export interface Workers { ingest: Worker; outbound: Worker; scheduler: Worker; }

export function startWorkers(): Workers {
  const ingest = new Worker('ingest', async (job) => {
    await step(job.data.convId as string);
  }, { connection: bullConnection });

  const outbound = new Worker('outbound', async (job) => {
    const { messageId, channel, externalUserId, text } = job.data as { messageId: string; channel: Channel; externalUserId: string; text: string };
    const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
    if (!m || m.status === 'delivered' || m.status === 'read') return;
    const res = await getAdapter(channel).send({ channel, externalUserId, text });
    if (!res.ok) throw new Error(res.error ?? 'send failed');
    await db.update(messages).set({ status: 'delivered', externalId: res.providerMessageId }).where(eq(messages.id, messageId));
    const [upd] = await db.select().from(messages).where(eq(messages.id, messageId));
    bus.publish({ type: 'message:new', conversationId: m.conversationId, message: upd as never });
  }, { connection: bullConnection });

  outbound.on('failed', async (job) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      const { messageId } = job.data as { messageId: string };
      await db.update(messages).set({ status: 'failed' }).where(eq(messages.id, messageId));
      const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
      if (m) bus.publish({ type: 'message:new', conversationId: m.conversationId, message: m as never });
    }
  });

  const scheduler = new Worker('scheduler', async (job) => {
    const { convId } = job.data as { convId: string };
    const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
    if (!c || c.status === 'cerrada' || c.state === 'estancada') return;
    await db.update(conversations).set({ state: 'estancada' }).where(eq(conversations.id, convId));
    const [upd] = await db.select().from(conversations).where(eq(conversations.id, convId));
    if (upd) bus.publish({ type: 'conversation:updated', conversation: upd as never });
  }, { connection: bullConnection });

  return { ingest, outbound, scheduler };
}

export async function stopWorkers(w: Workers): Promise<void> {
  await Promise.all([w.ingest.close(), w.outbound.close(), w.scheduler.close()]);
}
```

- [ ] **Step 4: Implement `src/workers/main.ts`** (entrypoint del proceso)

```ts
import { startWorkers } from './runtime.js';

const workers = startWorkers();
console.log('workers corriendo: ingest, outbound, scheduler');
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { void Promise.all([workers.ingest.close(), workers.outbound.close(), workers.scheduler.close()]).then(() => process.exit(0)); });
}
```

- [ ] **Step 5: Script `worker` en `packages/backend/package.json`** (junto a `dev`):

```json
    "worker": "node --env-file-if-exists=../../.env --watch --import tsx/esm src/workers/main.ts",
```

- [ ] **Step 6: Run test** — Expected: PASS (2 tests).

- [ ] **Step 7: Commit**

```bash
git add packages/backend/src/workers packages/backend/package.json packages/backend/test/workers.test.ts
git commit -m "feat(backend): workers BullMQ (ingest/outbound/scheduler) + entrypoint"
```

---

## Phase F — Integración con sub-proyecto 1

### Task F1: Outbound desde el panel + leads por estado + limpiar mock

**Files:**
- Modify: `packages/backend/src/modules/messages/routes.ts`
- Modify: `packages/backend/src/modules/stubs/routes.ts` (`/leads/stale`)
- Modify: `packages/backend/src/app.ts` (quitar internal)
- Delete: `packages/backend/src/modules/internal/routes.ts`, `packages/backend/src/scripts/mock-stream.ts`
- Modify: `packages/backend/package.json` (quitar `mock:stream`)
- Modify: `packages/backend/test/stubs.routes.test.ts` (leads por estado)
- Test: `packages/backend/test/messages.routes.test.ts` (sigue verde)

- [ ] **Step 1: Encolar outbound en el route de mensajes** — en `messages/routes.ts`, dentro del POST `/conversations/:id/messages`, tras `bus.publish(...)` y antes de `return reply.code(201).send(m)`, agregar (import arriba: `import { enqueueOutbound } from '../../core/queue.js';` y `import { channelIdentities } from '../../db/schema.js';`):

```ts
    try {
      const [ci] = await db.select().from(channelIdentities).where(eq(channelIdentities.id, conv.channelIdentityId));
      if (ci) await enqueueOutbound({ messageId: m!.id, channel: conv.channel, externalUserId: ci.externalId, text: body });
    } catch (err) { app.log.error(err); }
```
(`conv` ya está cargado en ese handler; `m` es el mensaje insertado. El try/catch garantiza que un fallo de encolado nunca rompe el request.)

- [ ] **Step 2: `/leads/stale` por estado real** — en `stubs/routes.ts`, reemplazar el handler de `/leads/stale` por:

```ts
  app.get('/leads/stale', async (req) => {
    requireCan(req, 'inbox:view');
    return db.select({
      conversationId: conversations.id, nombre: contacts.displayName,
      phone: contacts.phone, lastContactAt: conversations.lastMessageAt, materia: conversations.materia,
    }).from(conversations).innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(and(eq(conversations.state, 'estancada'), ne(conversations.status, 'cerrada')))
      .orderBy(conversations.lastMessageAt);
  });
```
Ajustar imports de drizzle en ese archivo: `import { desc, eq, and, ne } from 'drizzle-orm';` (quitar `lt` si quedó sin uso).

- [ ] **Step 3: Actualizar el test de stubs** — en `test/stubs.routes.test.ts`, el test de arrays sigue igual (devuelve `[]` cuando no hay estancadas). Agregar un caso que siembre una conversación `estancada` y verifique que aparece:

```ts
  it('leads/stale lista solo conversaciones estancadas', async () => {
    const sid = await login('agente');
    const { contacts, channelIdentities, conversations } = await import('../src/db/schema.js');
    const { db } = await import('../src/db/client.js');
    const [c] = await db.insert(contacts).values({ displayName: 'Estancado', phone: '+549' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-stale' }).returning();
    await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp', state: 'estancada', status: 'en_espera' });
    const res = await app.inject({ method: 'GET', url: '/leads/stale', cookies: { pys_sid: sid } });
    expect(res.json()).toHaveLength(1);
    expect(res.json()[0].nombre).toBe('Estancado');
  });
```

- [ ] **Step 4: Quitar internal + mock-stream**

Run:
```bash
git rm packages/backend/src/modules/internal/routes.ts packages/backend/src/scripts/mock-stream.ts
```
En `src/app.ts`: borrar `import { internalRoutes } ...` y `await app.register(internalRoutes);`.
En `package.json`: borrar la línea del script `"mock:stream": ...`.

- [ ] **Step 5: Verify**

Run: `pnpm --filter @pys/backend test messages stubs && pnpm --filter @pys/backend typecheck`
Expected: messages PASS, stubs PASS (incl. nuevo caso), typecheck limpio.

- [ ] **Step 6: Commit**

```bash
git add packages/backend
git commit -m "feat(backend): respuesta del agente sale por el canal; leads por estado real; baja mock-stream/internal"
```

---

### Task F2: Inyector de webhooks simulados

**Files:**
- Create: `packages/backend/src/scripts/sim-inbound.ts`
- Create: `packages/backend/src/scripts/scripts/happy-transito.json`
- Create: `packages/backend/src/scripts/scripts/rechazo.json`
- Modify: `packages/backend/package.json` (script `sim:inbound`)

- [ ] **Step 1: Guiones** — `src/scripts/scripts/happy-transito.json`:

```json
["hola", "tuve un accidente de tránsito y me lastimé", "sí, quiero coordinar una cita"]
```

`src/scripts/scripts/rechazo.json`:

```json
["hola", "no gracias, no me interesa"]
```

- [ ] **Step 2: `src/scripts/sim-inbound.ts`** (arma payloads reales por canal y postea al webhook)

```ts
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PORT = process.env.PORT ?? 3000;
const BASE = `http://localhost:${PORT}`;
const __dirname = dirname(fileURLToPath(import.meta.url));

function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}
const has = (name: string) => process.argv.includes(`--${name}`);

function buildPayload(channel: string, user: string, text: string) {
  const id = `${channel}-${user}-${Date.now()}-${Math.floor(performance.now())}`;
  if (channel === 'whatsapp') {
    return { entry: [{ changes: [{ value: { contacts: [{ profile: { name: user }, wa_id: user }], messages: [{ from: user, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] };
  }
  if (channel === 'tiktok') {
    return { data: { user: { open_id: user, nickname: user }, message: { id, create_time: Math.floor(Date.now() / 1000), type: 'text', content: text } } };
  }
  // messenger / instagram
  return { entry: [{ messaging: [{ sender: { id: user }, recipient: { id: 'PAGE' }, timestamp: Date.now(), message: { mid: id, text } }] }] };
}

async function postOne(channel: string, user: string, text: string) {
  const res = await fetch(`${BASE}/webhooks/${channel}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(buildPayload(channel, user, text)) });
  console.log(`→ ${channel} ${user}: "${text}" (${res.status})`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const channel = arg('channel', 'whatsapp')!;
  const user = arg('user', `sim-${channel}-1`)!;
  if (arg('script')) {
    const turns: string[] = JSON.parse(readFileSync(join(__dirname, 'scripts', `${arg('script')}.json`), 'utf8'));
    for (const t of turns) { await postOne(channel, user, t); await sleep(8000); }
    return;
  }
  if (has('stream')) {
    const interval = Number(arg('interval', '5')) * 1000;
    const frases = ['Hola, necesito ayuda', '¿Me podés llamar?', 'tuve un accidente', '¿cuánto sale?'];
    let i = 0;
    setInterval(() => { void postOne(channel, `${user}-${i % 3}`, frases[i % frases.length]!); i += 1; }, interval);
    console.log('stream corriendo (Ctrl-C para parar)');
    return;
  }
  await postOne(channel, user, arg('text', 'hola')!);
}
void main();
```

- [ ] **Step 3: Script en `package.json`** (junto a `dev`/`worker`):

```json
    "sim:inbound": "node --env-file-if-exists=../../.env --import tsx/esm src/scripts/sim-inbound.ts",
```

- [ ] **Step 4: Verify (manual, requiere api + worker levantados)**

Run: `pnpm --filter @pys/backend typecheck`
Expected: sin errores. (La prueba funcional e2e del guion va en G1.)

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/scripts/sim-inbound.ts packages/backend/src/scripts/scripts packages/backend/package.json
git commit -m "feat(backend): inyector de webhooks simulados (sim:inbound) que ejerce el pipeline real"
```

---

## Phase G — E2E + wiring

### Task G1: Test e2e del pipeline completo

**Files:**
- Test: `packages/backend/test/e2e.pipeline.test.ts`

- [ ] **Step 1: Write the test — `test/e2e.pipeline.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations, messages } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { startWorkers, stopWorkers } from '../src/workers/runtime.js';

let app: FastifyInstance;
let workers: Awaited<ReturnType<typeof startWorkers>>;
beforeAll(async () => { app = await buildApp(); await app.ready(); workers = startWorkers(); });
afterAll(async () => { await stopWorkers(workers); await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await redis.flushdb(); });

function wa(user: string, text: string) {
  const id = `wamid-${user}-${text.length}-${Date.now()}`;
  return { entry: [{ changes: [{ value: { contacts: [{ profile: { name: user }, wa_id: user }], messages: [{ from: user, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] };
}
function waitFor(fn: () => Promise<boolean>, ms = 6000): Promise<void> {
  const start = Date.now();
  return new Promise((res, rej) => { const t = setInterval(async () => { if (await fn()) { clearInterval(t); res(); } else if (Date.now() - start > ms) { clearInterval(t); rej(new Error('timeout')); } }, 60); });
}

describe('e2e pipeline', () => {
  it('camino feliz: bot saluda, califica tránsito, ofrece cita y hace handoff', async () => {
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('cliente1', 'hola') });
    await waitFor(async () => (await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'))).length >= 1);

    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('cliente1', 'tuve un accidente de tránsito') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.state === 'viable'; });

    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('cliente1', 'sí, quiero una cita') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.status === 'abierta_humano'; });

    const [conv] = await db.select().from(conversations);
    expect(conv!.materia).toBe('transito');
    expect(conv!.status).toBe('abierta_humano');
  });

  it('rechazo: termina cerrada', async () => {
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('cliente2', 'hola') });
    await waitFor(async () => (await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'))).length >= 1);
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('cliente2', 'no gracias') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.status === 'cerrada'; });
    const [conv] = await db.select().from(conversations);
    expect(conv!.followUp).toBe('rechazo');
  });
});
```

- [ ] **Step 2: Run test** — Expected: PASS (2 tests). (Usa el debounce de 50ms del env de test; los workers corren in-process.)

- [ ] **Step 3: Commit**

```bash
git add packages/backend/test/e2e.pipeline.test.ts
git commit -m "test(backend): e2e del pipeline completo (camino feliz + rechazo)"
```

---

### Task G2: Dev wiring (worker en `pnpm dev`) + verificación full

**Files:**
- Modify: `packages/backend/package.json` (el `dev` arranca api + worker)

- [ ] **Step 1: Que `pnpm dev` levante también el worker** — el root `pnpm dev` corre `pnpm -r --parallel dev`, y backend tiene un solo script `dev` (api). Cambiar el `dev` del backend para correr api + worker juntos. En `packages/backend/package.json`:

```json
    "dev": "node --env-file-if-exists=../../.env --watch --import tsx/esm src/main.ts & node --env-file-if-exists=../../.env --watch --import tsx/esm src/workers/main.ts",
```
NOTA: el `&` corre ambos en paralelo dentro del mismo script (bash). En Windows el dev se corre vía el shell del usuario; si `&` no aplica, documentar que el worker se levanta aparte con `pnpm --filter @pys/backend worker`. Verificá en este entorno cuál funciona y dejá el que ande; si `&` no es confiable, dejá `dev` solo con la api y agregá una nota en el commit de que el worker se corre con `pnpm --filter @pys/backend worker`.

- [ ] **Step 2: Verificación full (mirror CI)**

Run (con docker up + migraciones aplicadas):
```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```
Expected: todo verde. Conteo de tests del backend: 30 (sub-proyecto 1, menos los que no cambiaron) + nuevos (signature 3, whatsapp 3, meta 2, tiktok 2, webhooks 3, machine 4, stub-policy 4, scheduler 2, processor 3, workers 2, e2e 2, +1 leads). Confirmá que no hay regresiones y que no quedan archivos `.js` compilados en `src` tras el build:
```bash
find packages/*/src -name '*.js' -o -name '*.d.ts' | wc -l
```
Expected: 0.

- [ ] **Step 3: Commit**

```bash
git add packages/backend/package.json
git commit -m "chore(backend): pnpm dev levanta api + worker"
```

---

## Self-Review del plan (cobertura del spec)

- §3 Estructura → A1 (queue), B1–B4 (channels), C1 (webhooks), D1–D4 (engine), E1 (workers), F2 (sim-inbound). ✓
- §4 Adaptadores (4 canales, firma, identidad, sim) → B1–B4, C1 (resolución de identidad). ✓
- §5 Ingesta (dedup, debounce, gating, 200 rápido) → C1. ✓
- §6 Motor (machine, policy, stub, processor, last_bot_step_at) → A2, D1–D4. ✓
- §7 Envío (cola, reintentos, sim, integración panel, persistencia status) → A1, E1, F1. ✓
- §8 Scheduler (72hs, schedule/cancel, leads por estado) → D3, E1, F1. ✓
- §9 Inyector (modos, guiones, fixtures, deprecación mock) → F2, F1. ✓
- §10 Testing (unit/integración/e2e, teardown BullMQ, regresión sub-proy 1) → todos los tasks + G1. ✓
- §11 Criterios de aceptación → cubiertos por webhooks/processor/workers/e2e/stubs tests. ✓

## Notas de ejecución

- **Orden estricto:** A → B → C → D → E → F → G. C1 crea un stub de `scheduler.ts` que D3 completa (firmas estables).
- **DB+Redis requeridos** desde C1 en adelante (integración). `docker compose up -d` + migraciones.
- **Teardown BullMQ** en cada test que toca colas/workers: `closeQueues()` + `stopWorkers()` + `redis.quit()` en `afterAll`, o vitest cuelga.
- **Sim mode** (`CHANNELS_SIM=true`) por defecto; los envíos no pegan a providers. Conexión real = setear creds + `CHANNELS_SIM=false` + `CHANNELS_VERIFY_SIGNATURE=true`.
