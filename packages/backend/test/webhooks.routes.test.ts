import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations, messages, channelIdentities } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { createConnection } from '../src/channels/connections.js';
import type { WhatsappCreds } from '@pys/shared';
import waFixture from './fixtures/whatsapp.json';

const wa = (over: Partial<WhatsappCreds> = {}): WhatsappCreds => ({ phoneNumberId: 'PNID_FIX', accessToken: 't', verifyToken: 'mi-token', appSecret: 's', ...over });

async function clearDedup() {
  const keys = await redis.keys('dedup:*');
  if (keys.length) await redis.del(...keys);
}

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await clearDedup(); });

describe('POST /webhooks/:channel (ruteo por conexión)', () => {
  it('mensaje a número con conexión activa → crea conversación con connectionId', async () => {
    const conn = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    const res = await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(res.statusCode).toBe(200);
    const convs = await db.select().from(conversations);
    expect(convs).toHaveLength(1);
    expect(convs[0]!.connectionId).toBe(conn.id);
    expect(await db.select().from(messages)).toHaveLength(1);
  });

  it('mensaje a número SIN conexión (identityKey no matchea) → descarta, 0 conversaciones', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'Otro', creds: wa({ phoneNumberId: 'OTRO' }), isActive: true, flowId: null });
    const res = await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(res.statusCode).toBe(200);
    expect(await db.select().from(conversations)).toHaveLength(0);
    expect(await db.select().from(messages)).toHaveLength(0);
  });

  it('mensaje a número con conexión INACTIVA → descarta', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: false, flowId: null });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(await db.select().from(conversations)).toHaveLength(0);
  });

  it('GET verify usa el verify token de alguna conexión del canal', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ verifyToken: 'mi-token' }), isActive: true, flowId: null });
    const ok = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=mi-token&hub.challenge=ABC' });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe('ABC');
    const bad = await app.inject({ method: 'GET', url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=ABC' });
    expect(bad.statusCode).toBe(403);
  });

  it('dedup: el mismo providerMessageId dos veces = un solo mensaje', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    expect(await db.select().from(messages)).toHaveLength(1);
  });

  it('dos webhooks concurrentes del mismo número = una sola conversación', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    const p1 = app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    const p2 = app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waFixture });
    await Promise.all([p1, p2]);
    expect(await db.select().from(conversations)).toHaveLength(1);
    expect(await db.select().from(channelIdentities)).toHaveLength(1);
    expect(await db.select().from(messages)).toHaveLength(1);
  });
});
