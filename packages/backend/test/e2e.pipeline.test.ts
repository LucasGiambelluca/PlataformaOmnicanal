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
import { stubPolicy } from '../src/engine/stub-policy.js';
import { createConnection } from '../src/channels/connections.js';

async function clearDedup() {
  const keys = await redis.keys('dedup:*');
  if (keys.length) await redis.del(...keys);
}

let app: FastifyInstance;
let workers: Awaited<ReturnType<typeof startWorkers>>;
// Policy determinista: el e2e prueba el pipeline (ingesta→motor→envío→handoff),
// no la IA. Sin esto, OPENAI_API_KEY en el entorno activaría aiPolicy (no determinista).
beforeAll(async () => { app = await buildApp(); await app.ready(); workers = startWorkers(stubPolicy); });
afterAll(async () => { await stopWorkers(workers); await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => {
  await resetDb();
  await clearDedup();
  // El router B1 descarta mensajes sin conexión activa. wa() no incluye
  // metadata.phone_number_id → recipientKey = '' → fallback a única conexión activa.
  // Creamos esa única conexión aquí para que el ruteo funcione.
  await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'E2E', creds: { phoneNumberId: 'E2E_PNID', accessToken: 't', verifyToken: 'v', appSecret: 's' }, isActive: true, flowId: null });
});

function wa(user: string, text: string) {
  const id = `wamid-${user}-${text.length}-${Date.now()}`;
  return { entry: [{ changes: [{ value: { contacts: [{ profile: { name: user }, wa_id: user }], messages: [{ from: user, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] };
}
function waitFor(fn: () => Promise<boolean>, ms = 45000): Promise<void> {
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
