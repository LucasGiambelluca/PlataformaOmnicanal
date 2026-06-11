import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb, closeDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;

async function login(role: 'admin' | 'agente', email = `${role}@pys.com`) {
  await db.insert(users).values({ role, nombre: role, email, passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'x' } });
  return r.cookies.find((c) => c.name === 'pys_sid')!.value;
}

beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeDb(); });
beforeEach(async () => { await resetDb(); vi.restoreAllMocks(); });

describe('connections routes', () => {
  it('PUT guarda + testea y GET devuelve estado SIN secretos (admin)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    const sid = await login('admin');
    const put = await app.inject({
      method: 'PUT', url: '/connections/whatsapp', cookies: { pys_sid: sid },
      payload: { creds: { phoneNumberId: 'p', accessToken: 'SECRET_XYZ', verifyToken: 'vt', appSecret: 'as' }, isActive: true },
    });
    expect(put.statusCode).toBe(200);
    const get = await app.inject({ method: 'GET', url: '/connections', cookies: { pys_sid: sid } });
    expect(get.statusCode).toBe(200);
    expect(get.body).not.toContain('SECRET_XYZ');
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
    await app.inject({
      method: 'PUT', url: '/connections/whatsapp', cookies: { pys_sid: sid },
      payload: { creds: { phoneNumberId: 'p', accessToken: 't', verifyToken: 'vt', appSecret: 'as' }, isActive: true },
    });
    const del = await app.inject({ method: 'DELETE', url: '/connections/whatsapp', cookies: { pys_sid: sid } });
    expect(del.statusCode).toBe(204);
  });
});
