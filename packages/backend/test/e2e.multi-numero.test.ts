import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations, channelIdentities } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { createConnection } from '../src/channels/connections.js';
import type { WhatsappCreds } from '@pys/shared';
import waNum1 from './fixtures/whatsapp.json';
import waNum2 from './fixtures/whatsapp-num2.json';

const wa = (phoneNumberId: string): WhatsappCreds => ({ phoneNumberId, accessToken: 't', verifyToken: 'v', appSecret: 's' });

async function clearDedup() { const k = await redis.keys('dedup:*'); if (k.length) await redis.del(...k); }

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await clearDedup(); });

describe('multi-número: mismo contacto a dos números = dos conversaciones', () => {
  it('separa por connectionId', async () => {
    const c1 = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'Num1', creds: wa('PNID_FIX'), isActive: true, flowId: null });
    const c2 = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'Num2', creds: wa('PNID_2'), isActive: true, flowId: null });

    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waNum1 });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: waNum2 });

    const convs = await db.select().from(conversations);
    expect(convs).toHaveLength(2);
    expect(new Set(convs.map((c) => c.connectionId))).toEqual(new Set([c1.id, c2.id]));
    expect(await db.select().from(channelIdentities)).toHaveLength(1);
  });
});
