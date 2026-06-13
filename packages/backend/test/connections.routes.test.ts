import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { loginAsAdmin } from './helpers/auth.js';

let app: FastifyInstance;
let cookie: string;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); cookie = await loginAsAdmin(app); });

const waBody = { channel: 'whatsapp', provider: 'cloud_api', label: 'Previsionales', isActive: true, flowId: null,
  creds: { phoneNumberId: 'PN1', accessToken: 'SECRET_TOK', verifyToken: 'v', appSecret: 's' } };

describe('connections API (CRUD por id)', () => {
  it('POST crea, GET lista sin secretos, DELETE borra', async () => {
    const create = await app.inject({ method: 'POST', url: '/connections', headers: { cookie }, payload: waBody });
    expect(create.statusCode).toBe(200);
    const created = create.json();
    expect(created.label).toBe('Previsionales');
    expect(JSON.stringify(created)).not.toContain('SECRET_TOK');

    const list = await app.inject({ method: 'GET', url: '/connections', headers: { cookie } });
    expect(list.json()).toHaveLength(1);
    expect(JSON.stringify(list.json())).not.toContain('SECRET_TOK');

    const del = await app.inject({ method: 'DELETE', url: `/connections/${created.id}`, headers: { cookie } });
    expect(del.statusCode).toBe(204);
    const list2 = await app.inject({ method: 'GET', url: '/connections', headers: { cookie } });
    expect(list2.json()).toHaveLength(0);
  });

  it('PUT edita label/isActive/flowId', async () => {
    const created = (await app.inject({ method: 'POST', url: '/connections', headers: { cookie }, payload: waBody })).json();
    const put = await app.inject({ method: 'PUT', url: `/connections/${created.id}`, headers: { cookie }, payload: { label: 'Laboral', isActive: false } });
    expect(put.statusCode).toBe(200);
    expect(put.json().label).toBe('Laboral');
    expect(put.json().isActive).toBe(false);
  });

  it('sin login → 401/403', async () => {
    const res = await app.inject({ method: 'GET', url: '/connections' });
    expect([401, 403]).toContain(res.statusCode);
  });
});
