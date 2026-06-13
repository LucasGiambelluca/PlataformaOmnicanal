import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { resetDb, closeDb } from './helpers/db.js';
import { db } from '../src/db/client.js';
import { messages, conversations, contacts, channelIdentities } from '../src/db/schema.js';
import { createConnection } from '../src/channels/connections.js';
import { config } from '../src/core/config.js';
import type { WhatsappCreds } from '@pys/shared';

const wa = (over: Partial<WhatsappCreds> = {}): WhatsappCreds => ({ phoneNumberId: 'P1', accessToken: 'tok-de-la-conn', verifyToken: 'v', appSecret: 's', ...over });

let received: unknown = null;

vi.mock('../src/channels/registry.js', () => ({
  getAdapter: vi.fn((_channel: string, _provider: string) => ({
    channel: 'whatsapp',
    verify: () => ({ ok: true }),
    parseWebhook: () => [],
    recipientKeys: () => [],
    send: async (_msg: unknown, creds: unknown) => { received = creds; return { ok: true, providerMessageId: 'x1' }; },
  })),
}));

beforeEach(async () => { await resetDb(); received = null; });
afterAll(async () => { await closeDb(); });

describe('outbound resuelve creds por conexión', () => {
  it('runOutbound usa las creds de la conexión del mensaje', async () => {
    const conn = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    const [c] = await db.insert(contacts).values({ displayName: 'X' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: '549110001' }).returning();
    const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, connectionId: conn.id, channel: 'whatsapp', status: 'bot', state: 'nuevo' }).returning();
    const [m] = await db.insert(messages).values({ conversationId: conv!.id, direction: 'outbound_bot', type: 'text', body: 'hola', status: 'sent' }).returning();

    const prevSim = config.channelsSim;
    (config as { channelsSim: boolean }).channelsSim = false;
    try {
      const { runOutbound } = await import('../src/workers/runtime.js');
      await runOutbound({ messageId: m!.id, connectionId: conn.id, channel: 'whatsapp', externalUserId: '549110001', text: 'hola' });
      expect((received as WhatsappCreds).accessToken).toBe('tok-de-la-conn');
      const { eq } = await import('drizzle-orm');
      const [upd] = await db.select().from(messages).where(eq(messages.id, m!.id));
      expect(upd!.status).toBe('delivered');
    } finally {
      (config as { channelsSim: boolean }).channelsSim = prevSim;
    }
  });

  it('config.channelsSim=true fuerza SIM aunque la conexión esté activa', async () => {
    const conn = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    const [c] = await db.insert(contacts).values({ displayName: 'X' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: '549110002' }).returning();
    const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, connectionId: conn.id, channel: 'whatsapp', status: 'bot', state: 'nuevo' }).returning();
    const [m] = await db.insert(messages).values({ conversationId: conv!.id, direction: 'outbound_bot', type: 'text', body: 'hola', status: 'sent' }).returning();

    const prevSim = config.channelsSim;
    (config as { channelsSim: boolean }).channelsSim = true;
    try {
      const { runOutbound } = await import('../src/workers/runtime.js');
      await runOutbound({ messageId: m!.id, connectionId: conn.id, channel: 'whatsapp', externalUserId: '549110002', text: 'hola' });
      expect(received).toBeUndefined(); // adapter recibió creds undefined → SIM
    } finally {
      (config as { channelsSim: boolean }).channelsSim = prevSim;
    }
  });
});
