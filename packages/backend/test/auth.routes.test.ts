import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => {
  await resetDb();
  await db.insert(users).values({
    role: 'agente', nombre: 'Daiana', email: 'daiana@pys.com',
    passwordHash: await hashPassword('clave123'),
  });
});

describe('auth routes', () => {
  it('login OK setea cookie y /me devuelve user', async () => {
    const login = await app.inject({ method: 'POST', url: '/auth/login',
      payload: { email: 'daiana@pys.com', password: 'clave123' } });
    expect(login.statusCode).toBe(200);
    const cookie = login.cookies.find((c) => c.name === 'pys_sid')!;
    expect(cookie).toBeTruthy();
    const me = await app.inject({ method: 'GET', url: '/auth/me',
      cookies: { pys_sid: cookie.value } });
    expect(me.json().nombre).toBe('Daiana');
  });
  it('login con clave mala = 401', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login',
      payload: { email: 'daiana@pys.com', password: 'mala' } });
    expect(res.statusCode).toBe(401);
  });
  it('/me sin sesión = 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth/me' });
    expect(res.statusCode).toBe(401);
  });
  it('login con body inválido = 400 (no 500)', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'no-es-email' } });
    expect(res.statusCode).toBe(400);
  });
});
