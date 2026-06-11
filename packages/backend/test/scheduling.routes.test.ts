import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, agentAvailability, materiaAbogado } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function login(email: string, role: 'admin' | 'agente') {
  const [u] = await db.insert(users).values({ role, nombre: email, email, passwordHash: await hashPassword('x') }).returning();
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'x' } });
  return { sid: r.cookies.find((c) => c.name === 'pys_sid')!.value, id: u!.id };
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('scheduling routes (scoping)', () => {
  it('agente edita su propia disponibilidad (self)', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const res = await app.inject({ method: 'PUT', url: '/scheduling/agents/self/availability', cookies: { pys_sid: ana.sid },
      payload: { slotDurationMin: 45, availability: [{ weekday: 1, startMin: 540, endMin: 1080 }] } });
    expect(res.statusCode).toBe(200);
    const rows = await db.select().from(agentAvailability).where(eq(agentAvailability.agentId, ana.id));
    expect(rows.length).toBe(1);
    const [u] = await db.select().from(users).where(eq(users.id, ana.id));
    expect(u!.slotDurationMin).toBe(45);
  });

  it('agente NO puede editar disponibilidad ajena (403)', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const beto = await login('beto@pys.com', 'agente');
    const res = await app.inject({ method: 'PUT', url: `/scheduling/agents/${beto.id}/availability`, cookies: { pys_sid: ana.sid },
      payload: { slotDurationMin: 30, availability: [] } });
    expect(res.statusCode).toBe(403);
  });

  it('materia-map solo admin (agente 403)', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const admin = await login('admin@pys.com', 'admin');
    const forbidden = await app.inject({ method: 'PUT', url: '/scheduling/materia-map', cookies: { pys_sid: ana.sid }, payload: { map: [] } });
    expect(forbidden.statusCode).toBe(403);
    const ok = await app.inject({ method: 'PUT', url: '/scheduling/materia-map', cookies: { pys_sid: admin.sid },
      payload: { map: [{ materia: 'transito', agentId: ana.id }] } });
    expect(ok.statusCode).toBe(200);
    expect((await db.select().from(materiaAbogado)).length).toBe(1);
  });

  it('agente ve solo su propia fila en GET /scheduling/agents', async () => {
    const ana = await login('ana@pys.com', 'agente');
    await login('beto@pys.com', 'agente');
    const res = await app.inject({ method: 'GET', url: '/scheduling/agents', cookies: { pys_sid: ana.sid } });
    expect(res.json().length).toBe(1);
    expect(res.json()[0].agentId).toBe(ana.id);
  });
});
