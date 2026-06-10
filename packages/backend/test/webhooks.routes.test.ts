import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations, messages, channelIdentities } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import waFixture from './fixtures/whatsapp.json';

async function clearDedup() {
  const keys = await redis.keys('dedup:*');
  if (keys.length) await redis.del(...keys);
}

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await clearDedup(); });

describe('POST /webhooks/:channel', () => {
  it('crea contacto+identidad+conversación y persiste el mensaje', async () => {
    const res = await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(res.statusCode).toBe(200);
    const [ci] = await db.select().from(channelIdentities).where(eq(channelIdentities.externalId, '5491150000001'));
    expect(ci).toBeTruthy();
    const convs = await db.select().from(conversations);
    expect(convs).toHaveLength(1);
    const msgs = await db.select().from(messages);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.direction).toBe('inbound');
  });
  it('dedup: el mismo providerMessageId dos veces = un solo mensaje', async () => {
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(await db.select().from(messages)).toHaveLength(1);
  });
  it('GET verify devuelve el challenge', async () => {
    const res = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=dev-verify-token&hub.challenge=42' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('42');
  });
  it('GET verify usa el verify token de la conexión guardada', async () => {
    const { saveConnection } = await import('../src/channels/connections.js');
    await saveConnection('whatsapp', { phoneNumberId: 'p', accessToken: 't', verifyToken: 'mi-token', appSecret: 's' }, true);
    const ok = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=mi-token&hub.challenge=ABC' });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe('ABC');
    const bad = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=ABC' });
    expect(bad.statusCode).toBe(403);
  });
  it('dos webhooks concurrentes del mismo usuario nuevo = una sola conversación', async () => {
    const p1 = app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    const p2 = app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    await Promise.all([p1, p2]);
    expect(await db.select().from(conversations)).toHaveLength(1);
    expect(await db.select().from(channelIdentities)).toHaveLength(1);
    expect(await db.select().from(messages)).toHaveLength(1);
  });
});
