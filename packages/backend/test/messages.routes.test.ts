import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts, channelIdentities, conversations } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function setup() {
  await db.insert(users).values({ role: 'agente', nombre: 'A', email: 'a@pys.com',
    passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'a@pys.com', password: 'x' } });
  const sid = r.cookies.find((c) => c.name === 'pys_sid')!.value;
  const [c] = await db.insert(contacts).values({ displayName: 'María' }).returning();
  const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
  const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();
  return { sid, convId: conv!.id };
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('messages', () => {
  it('enviar como agente crea outbound_agent y aparece al listar', async () => {
    const { sid, convId } = await setup();
    // agent MUST take the conversation before sending (FIX 4)
    await app.inject({ method: 'POST', url: `/conversations/${convId}/take`, cookies: { pys_sid: sid } });
    const send = await app.inject({ method: 'POST', url: `/conversations/${convId}/messages`,
      cookies: { pys_sid: sid }, payload: { body: 'Hola, tu caso es viable' } });
    expect(send.statusCode).toBe(201);
    expect(send.json().direction).toBe('outbound_agent');
    const list = await app.inject({ method: 'GET', url: `/conversations/${convId}/messages`, cookies: { pys_sid: sid } });
    expect(list.json()).toHaveLength(1);
  });

  it('agente no asignado no puede responder (403)', async () => {
    const { sid, convId } = await setup();
    // first agent takes the conversation
    await app.inject({ method: 'POST', url: `/conversations/${convId}/take`, cookies: { pys_sid: sid } });
    // second agent tries to send
    await db.insert(users).values({ role: 'agente', nombre: 'B', email: 'b@pys.com', passwordHash: await hashPassword('x') });
    const r2 = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'b@pys.com', password: 'x' } });
    const sidB = r2.cookies.find((c) => c.name === 'pys_sid')!.value;
    const res = await app.inject({ method: 'POST', url: `/conversations/${convId}/messages`,
      cookies: { pys_sid: sidB }, payload: { body: 'intruso' } });
    expect(res.statusCode).toBe(403);
  });
});
