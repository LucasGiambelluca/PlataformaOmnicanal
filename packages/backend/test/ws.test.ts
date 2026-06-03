import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts, channelIdentities, conversations } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance; let baseUrl: string;
beforeAll(async () => { app = await buildApp(); await app.listen({ port: 0, host: '127.0.0.1' });
  const a = app.server.address(); baseUrl = typeof a === 'object' && a ? `127.0.0.1:${a.port}` : ''; });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('websocket', () => {
  it('recibe message:new al enviar por REST', async () => {
    await db.insert(users).values({ role: 'agente', nombre: 'A', email: 'a@pys.com', passwordHash: await hashPassword('x') });
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'a@pys.com', password: 'x' } });
    const sid = login.cookies.find((c) => c.name === 'pys_sid')!.value;
    const [c] = await db.insert(contacts).values({ displayName: 'M' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
    const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();

    // agent must take the conversation before sending (FIX 4)
    await app.inject({ method: 'POST', url: `/conversations/${conv!.id}/take`, cookies: { pys_sid: sid } });
    const ws = new WebSocket(`ws://${baseUrl}/ws`, { headers: { cookie: `pys_sid=${sid}` } });
    const got = new Promise<any>((resolve) => ws.on('message', (d) => resolve(JSON.parse(d.toString()))));
    await new Promise((r) => ws.on('open', r));
    await app.inject({ method: 'POST', url: `/conversations/${conv!.id}/messages`, cookies: { pys_sid: sid }, payload: { body: 'hola' } });
    const evt = await got;
    expect(evt.type).toBe('message:new');
    ws.close();
  });
});
