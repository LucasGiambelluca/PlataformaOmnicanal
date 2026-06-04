import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function login(role: 'admin' | 'agente') {
  await db.insert(users).values({ role, nombre: role, email: `${role}@pys.com`, passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: `${role}@pys.com`, password: 'x' } });
  return r.cookies.find((c) => c.name === 'pys_sid')!.value;
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('stubs', () => {
  it('appointments/legalsurf/stale-leads devuelven arrays', async () => {
    const sid = await login('agente');
    for (const url of ['/appointments', '/legalsurf/orders', '/leads/stale']) {
      const res = await app.inject({ method: 'GET', url, cookies: { pys_sid: sid } });
      expect(res.statusCode).toBe(200);
      expect(Array.isArray(res.json())).toBe(true);
    }
  });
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

  it('metrics/global: agente 403, admin 200', async () => {
    const ag = await login('agente');
    expect((await app.inject({ method: 'GET', url: '/metrics/global', cookies: { pys_sid: ag } })).statusCode).toBe(403);
    await resetDb();
    const ad = await login('admin');
    expect((await app.inject({ method: 'GET', url: '/metrics/global', cookies: { pys_sid: ad } })).statusCode).toBe(200);
  });
});
