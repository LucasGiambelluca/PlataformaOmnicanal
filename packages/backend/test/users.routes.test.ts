import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function loginAs(role: 'admin' | 'agente') {
  await db.insert(users).values({ role, nombre: role, email: `${role}@pys.com`,
    passwordHash: await hashPassword('x') });
  const res = await app.inject({ method: 'POST', url: '/auth/login',
    payload: { email: `${role}@pys.com`, password: 'x' } });
  return res.cookies.find((c) => c.name === 'pys_sid')!.value;
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('users module', () => {
  it('admin crea agente con teléfono', async () => {
    const sid = await loginAs('admin');
    const res = await app.inject({ method: 'POST', url: '/users', cookies: { pys_sid: sid },
      payload: { role: 'agente', nombre: 'Serena', email: 'serena@pys.com',
        password: 'clave', phone: '+5491150000', office: 'quilmes' } });
    expect(res.statusCode).toBe(201);
    expect(res.json().email).toBe('serena@pys.com');
  });
  it('agente NO puede crear usuarios (403)', async () => {
    const sid = await loginAs('agente');
    const res = await app.inject({ method: 'POST', url: '/users', cookies: { pys_sid: sid },
      payload: { role: 'agente', nombre: 'X', email: 'x@pys.com', password: 'y' } });
    expect(res.statusCode).toBe(403);
  });
});
