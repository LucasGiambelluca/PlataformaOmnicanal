import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { createConnection } from '../src/channels/connections.js';
import { config } from '../src/core/config.js';
import type { WhatsappCreds } from '@pys/shared';
import waFixtureJson from './fixtures/whatsapp.json';

const APP_SECRET = 'test-app-secret-hmac';
const wa = (over: Partial<WhatsappCreds> = {}): WhatsappCreds =>
  ({ phoneNumberId: 'PNID_FIX', accessToken: 't', verifyToken: 'mi-token', appSecret: APP_SECRET, ...over });

// Use the same raw JSON string for both signing and sending, so bytes are identical.
const rawBody = JSON.stringify(waFixtureJson);

function computeSig(secret: string, body: string): string {
  const mac = createHmac('sha256', secret).update(Buffer.from(body)).digest('hex');
  return `sha256=${mac}`;
}

async function clearDedup() {
  const keys = await redis.keys('dedup:*');
  if (keys.length) await redis.del(...keys);
}

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await clearDedup(); });

describe('webhook HMAC firma por conexión', () => {
  it('firma válida con appSecret de la conexión → 200 y crea conversación', async () => {
    (config as { channelsVerifySignature: boolean }).channelsVerifySignature = true;
    try {
      await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
      const validSig = computeSig(APP_SECRET, rawBody);
      const res = await app.inject({
        method: 'POST',
        url: '/webhooks/whatsapp',
        headers: { 'x-hub-signature-256': validSig, 'content-type': 'application/json' },
        payload: rawBody,
      });
      expect(res.statusCode).toBe(200);
      expect(await db.select().from(conversations)).toHaveLength(1);
    } finally {
      (config as { channelsVerifySignature: boolean }).channelsVerifySignature = false;
    }
  });

  it('firma inválida con appSecret de la conexión → 401 y NO crea conversación', async () => {
    (config as { channelsVerifySignature: boolean }).channelsVerifySignature = true;
    try {
      await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
      const res = await app.inject({
        method: 'POST',
        url: '/webhooks/whatsapp',
        headers: { 'x-hub-signature-256': 'sha256=deadbeef', 'content-type': 'application/json' },
        payload: rawBody,
      });
      expect(res.statusCode).toBe(401);
      expect(await db.select().from(conversations)).toHaveLength(0);
    } finally {
      (config as { channelsVerifySignature: boolean }).channelsVerifySignature = false;
    }
  });
});
