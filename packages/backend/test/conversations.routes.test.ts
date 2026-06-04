import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts, channelIdentities, conversations } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function login(role: 'admin' | 'agente', email = `${role}@pys.com`) {
  await db.insert(users).values({ role, nombre: role, email, passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'x' } });
  return r.cookies.find((c) => c.name === 'pys_sid')!.value;
}
async function seedConversation() {
  const [c] = await db.insert(contacts).values({ displayName: 'María' }).returning();
  const [ci] = await db.insert(channelIdentities).values({
    contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
  const [conv] = await db.insert(conversations).values({
    contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp', materia: 'transito' }).returning();
  return conv!;
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('conversations', () => {
  it('lista la bandeja', async () => {
    const sid = await login('agente');
    await seedConversation();
    const res = await app.inject({ method: 'GET', url: '/conversations', cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(1);
  });
  it('tomar conversación la asigna y cambia status', async () => {
    const sid = await login('agente');
    const conv = await seedConversation();
    const res = await app.inject({ method: 'POST', url: `/conversations/${conv.id}/take`, cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('abierta_humano');
    expect(res.json().assignedAgentId).toBeTruthy();
  });
  it('take de conversación ya asignada por otro agente = 409', async () => {
    const agA = await login('agente', 'a@pys.com');
    const conv = await seedConversation();
    await app.inject({ method: 'POST', url: `/conversations/${conv.id}/take`, cookies: { pys_sid: agA } });
    const agB = await login('agente', 'b@pys.com');
    const res = await app.inject({ method: 'POST', url: `/conversations/${conv.id}/take`, cookies: { pys_sid: agB } });
    expect(res.statusCode).toBe(409);
  });
  it('reasignar ajena: agente 403', async () => {
    const agA = await login('agente', 'a@pys.com');
    const conv = await seedConversation();
    await app.inject({ method: 'POST', url: `/conversations/${conv.id}/take`, cookies: { pys_sid: agA } });
    const agB = await login('agente', 'b@pys.com');
    const forbidden = await app.inject({ method: 'POST', url: `/conversations/${conv.id}/reassign`,
      cookies: { pys_sid: agB }, payload: {} });
    expect(forbidden.statusCode).toBe(403);
  });
  it('release devuelve la conversación al bot', async () => {
    const sid = await login('agente');
    const conv = await seedConversation();
    await app.inject({ method: 'POST', url: `/conversations/${conv.id}/take`, cookies: { pys_sid: sid } });
    const res = await app.inject({ method: 'POST', url: `/conversations/${conv.id}/release`, cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('bot');
    expect(res.json().assignedAgentId).toBeNull();
  });
});
