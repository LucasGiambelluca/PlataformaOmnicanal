import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { validateGraph } from '../src/modules/flows/validate.js';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { eq } from 'drizzle-orm';
import { users, flows, flowExecutions, contacts, channelIdentities, conversations } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

const okNodes = [
  { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
  { id: 'n1', type: 'message', data: { text: 'hi' }, position: { x: 0, y: 0 } },
];
const okEdges = [{ id: 'e', source: 'n0', target: 'n1' }];

describe('validateGraph', () => {
  it('acepta un grafo con start y edges validos', () => {
    expect(validateGraph(okNodes as never, okEdges as never)).toEqual([]);
  });
  it('rechaza si no hay nodo start', () => {
    const errs = validateGraph([{ id: 'n1', type: 'message', data: {}, position: { x: 0, y: 0 } }] as never, []);
    expect(errs).toContain('falta nodo start');
  });
  it('rechaza edge que apunta a nodo inexistente', () => {
    const errs = validateGraph(okNodes as never, [{ id: 'e', source: 'n0', target: 'zzz' }] as never);
    expect(errs.some((e) => e.includes('zzz'))).toBe(true);
  });
  it('rechaza tipo de nodo desconocido', () => {
    const errs = validateGraph([{ id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } }, { id: 'n1', type: 'foo', data: {}, position: { x: 0, y: 0 } }] as never, []);
    expect(errs.some((e) => e.includes('foo'))).toBe(true);
  });
  it('rechaza aiOrchestrator sin intents', () => {
    const errs = validateGraph([
      { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
      { id: 'o', type: 'aiOrchestrator', data: { intents: [] }, position: { x: 0, y: 0 } },
    ] as never, []);
    expect(errs.some((e) => e.includes('intent'))).toBe(true);
  });
  it('rechaza handles duplicados en switch', () => {
    const errs = validateGraph([
      { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
      { id: 's', type: 'switch', data: { varName: 'x', cases: [{ value: 'a', handle: 'h' }, { value: 'b', handle: 'h' }] }, position: { x: 0, y: 0 } },
    ] as never, []);
    expect(errs.some((e) => e.includes('duplicad'))).toBe(true);
  });
});

// ── Integration tests ──────────────────────────────────────────────────────

let app: FastifyInstance;

async function login(role: 'admin' | 'agente', email = `${role}@pys.com`) {
  await db.insert(users).values({ role, nombre: role, email, passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'x' } });
  return r.cookies.find((c) => c.name === 'pys_sid')!.value;
}

const validFlowPayload = {
  name: 'Flujo test',
  trigger: { channel: 'whatsapp', type: 'channel' },
  nodes: [
    { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
    { id: 'n1', type: 'message', data: { text: 'hola' }, position: { x: 100, y: 0 } },
  ],
  edges: [{ id: 'e1', source: 'n0', target: 'n1' }],
};

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('flows routes', () => {
  it('POST /flows como admin con grafo válido → 200, retorna flow con id', async () => {
    const sid = await login('admin');
    const res = await app.inject({
      method: 'POST', url: '/flows', cookies: { pys_sid: sid },
      payload: validFlowPayload,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.id).toBeTruthy();
    expect(body.name).toBe('Flujo test');
    expect(body.isActive).toBe(false);
  });

  it('POST /flows con grafo inválido (sin start) → 400', async () => {
    const sid = await login('admin');
    const invalidPayload = {
      ...validFlowPayload,
      nodes: [{ id: 'n1', type: 'message', data: { text: 'hola' }, position: { x: 0, y: 0 } }],
      edges: [],
    };
    const res = await app.inject({
      method: 'POST', url: '/flows', cookies: { pys_sid: sid },
      payload: invalidPayload,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('falta nodo start');
  });

  it('POST /flows/:id/activate → activa el flujo y desactiva otro activo del mismo canal', async () => {
    const sid = await login('admin');

    // Seed dos flujos del mismo canal, ambos activos inicialmente via insert directo
    const [flowA] = await db.insert(flows).values({
      name: 'Flujo A', trigger: { channel: 'whatsapp', type: 'channel' },
      nodes: [], edges: [], isActive: true, isDefault: false,
    }).returning();
    const [flowB] = await db.insert(flows).values({
      name: 'Flujo B', trigger: { channel: 'whatsapp', type: 'channel' },
      nodes: [], edges: [], isActive: false, isDefault: false,
    }).returning();

    // Activa flowB
    const res = await app.inject({
      method: 'POST', url: `/flows/${flowB!.id}/activate`, cookies: { pys_sid: sid },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().isActive).toBe(true);

    // flowA debe haberse desactivado
    const allFlows = await db.select().from(flows);
    const a = allFlows.find((f) => f.id === flowA!.id);
    const b = allFlows.find((f) => f.id === flowB!.id);
    expect(a!.isActive).toBe(false);
    expect(b!.isActive).toBe(true);
  });

  it('GET /flows como agente → 403', async () => {
    const sid = await login('agente');
    const res = await app.inject({ method: 'GET', url: '/flows', cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(403);
  });

  it('POST /flows ignora isActive del body (solo /activate activa)', async () => {
    const sid = await login('admin');
    const res = await app.inject({
      method: 'POST', url: '/flows', cookies: { pys_sid: sid },
      payload: { ...validFlowPayload, isActive: true },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().isActive).toBe(false);
  });

  it('DELETE /flows/:id borra el flujo y sus ejecuciones (admin)', async () => {
    const sid = await login('admin');
    const [f] = await db.insert(flows).values({ name: 'x', trigger: { channel: 'whatsapp', type: 'channel' }, nodes: [{ id: 's', type: 'start', data: {}, position: { x: 0, y: 0 } }], edges: [] }).returning();
    const [ct] = await db.insert(contacts).values({ displayName: 'T' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: ct!.id, channel: 'whatsapp', externalId: 'z1' }).returning();
    const [c] = await db.insert(conversations).values({ contactId: ct!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();
    await db.insert(flowExecutions).values({ conversationId: c!.id, flowId: f!.id, context: {} });
    const res = await app.inject({ method: 'DELETE', url: `/flows/${f!.id}`, cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(204);
    const rows = await db.select().from(flows).where(eq(flows.id, f!.id));
    expect(rows.length).toBe(0);
  });

  it('DELETE /flows/:id 404 si no existe (admin)', async () => {
    const sid = await login('admin');
    const res = await app.inject({ method: 'DELETE', url: '/flows/00000000-0000-0000-0000-000000000000', cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(404);
  });

  it('DELETE /flows/:id 403 para agente', async () => {
    const sid = await login('agente');
    const [f] = await db.insert(flows).values({ name: 'x', trigger: { channel: 'whatsapp', type: 'channel' }, nodes: [], edges: [] }).returning();
    const res = await app.inject({ method: 'DELETE', url: `/flows/${f!.id}`, cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(403);
  });

  it('PUT /flows/:id rechaza cambio de canal en flujo activo', async () => {
    const sid = await login('admin');
    const [activeFlow] = await db.insert(flows).values({
      name: 'Flujo Activo', trigger: { channel: 'whatsapp', type: 'channel' },
      nodes: okNodes, edges: okEdges, isActive: true, isDefault: false,
    }).returning();

    const res = await app.inject({
      method: 'PUT', url: `/flows/${activeFlow!.id}`, cookies: { pys_sid: sid },
      payload: {
        name: 'Flujo Activo',
        trigger: { channel: 'instagram', type: 'channel' },
        nodes: okNodes,
        edges: okEdges,
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('canal');
  });
});
