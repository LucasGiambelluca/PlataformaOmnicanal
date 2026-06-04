import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/client.js';
import { contacts, channelIdentities, conversations, messages } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { outboundQueue, schedulerQueue, closeQueues } from '../src/core/queue.js';
import { startWorkers, stopWorkers } from '../src/workers/runtime.js';

async function clearDedup() {
  const keys = await redis.keys('dedup:*');
  if (keys.length) await redis.del(...keys);
}

let workers: Awaited<ReturnType<typeof startWorkers>>;
beforeAll(() => { workers = startWorkers(); });
afterAll(async () => { await stopWorkers(workers); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await clearDedup(); });

async function seedOutbound() {
  const [c] = await db.insert(contacts).values({ displayName: 'M' }).returning();
  const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
  const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();
  const [m] = await db.insert(messages).values({ conversationId: conv!.id, direction: 'outbound_bot', type: 'text', body: 'hola', status: 'sent' }).returning();
  return { convId: conv!.id, messageId: m!.id };
}
function waitFor(fn: () => Promise<boolean>, ms = 4000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const t = setInterval(async () => {
      if (await fn()) { clearInterval(t); resolve(); }
      else if (Date.now() - start > ms) { clearInterval(t); reject(new Error('timeout')); }
    }, 50);
  });
}

describe('workers', () => {
  it('outbound worker marca el mensaje delivered (sim transport)', async () => {
    const { messageId } = await seedOutbound();
    await outboundQueue.add('send', { messageId, channel: 'whatsapp', externalUserId: 'wa-1', text: 'hola' }, { attempts: 1 });
    await waitFor(async () => {
      const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
      return m?.status === 'delivered';
    });
    const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
    expect(m!.status).toBe('delivered');
  });
  it('scheduler worker marca estancada al disparar el job', async () => {
    const { convId } = await seedOutbound();
    await schedulerQueue.add('stale', { convId }, { delay: 50 });
    await waitFor(async () => {
      const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
      return c?.state === 'estancada';
    });
    const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
    expect(c!.state).toBe('estancada');
  });
});
