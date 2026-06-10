import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { CHANNELS, type Channel } from '@pys/shared';
import { db } from '../../db/client.js';
import { contacts, channelIdentities, conversations, messages } from '../../db/schema.js';
import { redis } from '../../core/redis.js';
import { bus } from '../../core/events.js';
import { config } from '../../core/config.js';
import { getAdapter } from '../../channels/registry.js';
import { getCreds } from '../../channels/connections.js';
import { verifyMetaSignature } from '../../channels/signature.js';
import type { NormalizedInbound } from '../../channels/types.js';
import { scheduleFlush } from '../../core/queue.js';
import { cancelStale } from '../../engine/scheduler.js';

declare module 'fastify' { interface FastifyRequest { rawBody?: Buffer } }

function isChannel(s: string): s is Channel { return (CHANNELS as readonly string[]).includes(s); }

async function resolveConversation(inb: NormalizedInbound) {
  let ci = (await db.select().from(channelIdentities)
    .where(and(eq(channelIdentities.channel, inb.channel), eq(channelIdentities.externalId, inb.externalUserId))))[0];
  if (!ci) {
    const [c] = await db.insert(contacts).values({ displayName: inb.handle ?? inb.externalUserId }).returning();
    ci = (await db.insert(channelIdentities).values({ contactId: c!.id, channel: inb.channel, externalId: inb.externalUserId, handle: inb.handle }).onConflictDoNothing().returning())[0];
    if (!ci) {
      ci = (await db.select().from(channelIdentities)
        .where(and(eq(channelIdentities.channel, inb.channel), eq(channelIdentities.externalId, inb.externalUserId))))[0];
    }
  }
  let conv = (await db.select().from(conversations)
    .where(and(eq(conversations.channelIdentityId, ci!.id), eq(conversations.channel, inb.channel))))[0];
  if (!conv) {
    conv = (await db.insert(conversations).values({ contactId: ci!.contactId, channelIdentityId: ci!.id, channel: inb.channel, status: 'bot', state: 'nuevo' }).onConflictDoNothing().returning())[0];
    if (!conv) {
      conv = (await db.select().from(conversations)
        .where(and(eq(conversations.channelIdentityId, ci!.id), eq(conversations.channel, inb.channel))))[0];
    }
  }
  return conv!;
}

export async function webhookRoutes(app: FastifyInstance) {
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    (req as FastifyRequest).rawBody = body as Buffer;
    try { done(null, (body as Buffer).length ? JSON.parse((body as Buffer).toString('utf8')) : {}); }
    catch (e) { done(e as Error, undefined); }
  });

  app.get('/webhooks/:channel', async (req, reply) => {
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) return reply.code(404).send({ error: 'canal inválido' });
    const q = req.query as Record<string, string | undefined>;
    if (channel === 'tiktok') return reply.code(200).send(q['challenge'] ?? '');
    const creds = await getCreds(channel) as { verifyToken?: string } | null;
    const expected = creds?.verifyToken ?? config.metaVerifyToken;
    if (q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === expected) {
      return reply.code(200).send(q['hub.challenge'] ?? '');
    }
    return reply.code(403).send({ error: 'verify falló' });
  });

  app.post('/webhooks/:channel', async (req, reply) => {
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) return reply.code(404).send({ error: 'canal inválido' });
    const adapter = getAdapter(channel);
    if (config.channelsVerifySignature && channel !== 'tiktok') {
      const creds = await getCreds(channel) as { appSecret?: string } | null;
      const secret = creds?.appSecret ?? config.metaAppSecret;
      const ok = verifyMetaSignature(req.rawBody ?? Buffer.alloc(0), req.headers['x-hub-signature-256'] as string | undefined, secret);
      if (!ok) return reply.code(401).send({ error: 'firma inválida' });
    }
    const inbound = adapter.parseWebhook({ body: req.body, headers: req.headers as Record<string, string | undefined> });
    for (const inb of inbound) {
      const dedupKey = `dedup:${inb.channel}:${inb.providerMessageId}`;
      const fresh = await redis.set(dedupKey, '1', 'EX', 86400, 'NX');
      if (fresh === null) continue;
      try {
        const conv = await resolveConversation(inb);
        const [m] = await db.insert(messages).values({
          conversationId: conv.id, direction: 'inbound', type: inb.type, body: inb.text ?? '',
          mediaUrl: inb.mediaUrl, externalId: inb.providerMessageId, status: 'received',
        }).onConflictDoNothing().returning();
        if (!m) continue;
        await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conv.id));
        bus.publish({ type: 'message:new', conversationId: conv.id, message: m as never });
        await cancelStale(conv.id);
        if (conv.status === 'bot') await scheduleFlush(conv.id);
      } catch (err) {
        await redis.del(dedupKey).catch(() => {});
        req.log.error(err);
      }
    }
    return reply.code(200).send({ ok: true });
  });
}
