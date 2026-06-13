import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations, messages, flows } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { startWorkers, stopWorkers } from '../src/workers/runtime.js';
import { createFlowPolicy } from '../src/engine/flow/flow-policy.js';
import { DrizzleFlowDataSource } from '../src/engine/flow/drizzle-data-source.js';
import { registerExecutors } from '../src/engine/flow/bootstrap.js';
import { DEFAULT_FLOW_NODES, DEFAULT_FLOW_EDGES, DEFAULT_FLOW_TRIGGER } from '../src/db/flows/default-flow.js';
import { createConnection } from '../src/channels/connections.js';

let app: FastifyInstance;
let workers: Awaited<ReturnType<typeof startWorkers>>;

async function clearDedup() { const k = await redis.keys('dedup:*'); if (k.length) await redis.del(...k); }
function wa(user: string, text: string) {
  const id = `wamid-${user}-${text.length}-${Date.now()}`;
  return { entry: [{ changes: [{ value: { contacts: [{ profile: { name: user }, wa_id: user }], messages: [{ from: user, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] };
}
function waitFor(fn: () => Promise<boolean>, ms = 45000): Promise<void> {
  const start = Date.now();
  return new Promise((res, rej) => { const t = setInterval(async () => { if (await fn()) { clearInterval(t); res(); } else if (Date.now() - start > ms) { clearInterval(t); rej(new Error('timeout')); } }, 60); });
}
async function seedDefaultFlow() {
  await db.insert(flows).values({ name: 'default', trigger: DEFAULT_FLOW_TRIGGER, nodes: DEFAULT_FLOW_NODES, edges: DEFAULT_FLOW_EDGES, isActive: true, isDefault: true });
}

beforeAll(async () => {
  registerExecutors();
  app = await buildApp(); await app.ready();
  workers = startWorkers(createFlowPolicy(new DrizzleFlowDataSource()));
});
afterAll(async () => { await stopWorkers(workers); await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => {
  await resetDb();
  await clearDedup();
  await seedDefaultFlow();
  // El router multi-conexión descarta mensajes sin conexión activa para el recipientKey.
  // wa() no incluye metadata.phone_number_id → recipientKey = '' → el router cae al
  // fallback "única conexión activa del canal". Creamos esa conexión aquí.
  await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'E2E', creds: { phoneNumberId: 'E2E_PNID', accessToken: 't', verifyToken: 'v', appSecret: 's' }, isActive: true, flowId: null });
});

describe('e2e flujo default (paridad stub)', () => {
  it('camino feliz: saluda, califica, ofrece cita y handoff', async () => {
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli1', 'hola') });
    await waitFor(async () => (await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'))).length >= 1);
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli1', 'tuve un accidente de tránsito') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.state === 'viable'; });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli1', 'sí, quiero una cita') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.status === 'abierta_humano'; });
    const [conv] = await db.select().from(conversations);
    expect(conv!.materia).toBe('transito');
    expect(conv!.state).toBe('agendando');
    expect(conv!.status).toBe('abierta_humano');
  });

  it('rechazo: termina cerrada', async () => {
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli2', 'hola') });
    await waitFor(async () => (await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'))).length >= 1);
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli2', 'no gracias') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.status === 'cerrada'; });
    const [conv] = await db.select().from(conversations);
    expect(conv!.followUp).toBe('rechazo');
  });

  it('hostilidad en fase cita cierra la conversacion', async () => {
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli3', 'hola') });
    await waitFor(async () => (await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'))).length >= 1);
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli3', 'tuve un accidente de tránsito') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.state === 'viable'; });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli3', 'son unos estafadores, basura') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.status === 'cerrada'; });
    const [conv] = await db.select().from(conversations);
    expect(conv!.followUp).toBe('hostil');
  });
});
