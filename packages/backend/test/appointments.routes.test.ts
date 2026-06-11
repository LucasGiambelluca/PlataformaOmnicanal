import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts, appointments } from '../src/db/schema.js';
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

describe('appointments routes (scoping)', () => {
  it('agente ve solo sus citas; admin ve todas', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const beto = await login('beto@pys.com', 'agente');
    const admin = await login('admin@pys.com', 'admin');
    const [c] = await db.insert(contacts).values({ displayName: 'Lead' }).returning();
    await db.insert(appointments).values([
      { contactId: c!.id, agentId: ana.id, office: 'caba', scheduledAt: new Date('2026-07-01T13:00:00Z'), durationMin: 30, status: 'pendiente' },
      { contactId: c!.id, agentId: beto.id, office: 'quilmes', scheduledAt: new Date('2026-07-01T14:00:00Z'), durationMin: 30, status: 'pendiente' },
    ]);
    const rAna = await app.inject({ method: 'GET', url: '/appointments', cookies: { pys_sid: ana.sid } });
    expect(rAna.json().length).toBe(1);
    expect(rAna.json()[0].agentId).toBe(ana.id);
    const rAdmin = await app.inject({ method: 'GET', url: '/appointments', cookies: { pys_sid: admin.sid } });
    expect(rAdmin.json().length).toBe(2);
  });

  it('agente no puede cancelar cita ajena (403); sí la propia', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const beto = await login('beto@pys.com', 'agente');
    const [c] = await db.insert(contacts).values({ displayName: 'Lead' }).returning();
    const [appt] = await db.insert(appointments).values({ contactId: c!.id, agentId: beto.id, office: 'caba', scheduledAt: new Date('2026-07-01T13:00:00Z'), durationMin: 30, status: 'pendiente' }).returning();
    const forbidden = await app.inject({ method: 'POST', url: `/appointments/${appt!.id}/cancel`, cookies: { pys_sid: ana.sid } });
    expect(forbidden.statusCode).toBe(403);
    const own = await app.inject({ method: 'POST', url: `/appointments/${appt!.id}/cancel`, cookies: { pys_sid: beto.sid } });
    expect(own.statusCode).toBe(200);
    const [after] = await db.select().from(appointments).where(eq(appointments.id, appt!.id));
    expect(after!.status).toBe('cancelada');
  });
});
