import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { asc, eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { messages, conversations, channelIdentities } from '../../db/schema.js';
import { requireCan } from '../../core/auth/middleware.js';
import { NotFound, Forbidden, Conflict } from '../../core/errors.js';
import { bus } from '../../core/events.js';
import { enqueueOutbound } from '../../core/queue.js';
import { scheduleStale } from '../../engine/scheduler.js';

const convParam = z.object({ id: z.string().uuid() });
const sendSchema = z.object({ body: z.string().min(1) });

export async function messagesRoutes(app: FastifyInstance) {
  app.get('/conversations/:id/messages', async (req) => {
    requireCan(req, 'inbox:view');
    const { id } = convParam.parse(req.params);
    return db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(asc(messages.createdAt));
  });

  app.post('/conversations/:id/messages', async (req, reply) => {
    const u = requireCan(req, 'conversation:respond');
    const { id } = convParam.parse(req.params);
    const { body } = sendSchema.parse(req.body);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
    if (!conv) throw NotFound();
    if (conv.status === 'cerrada') throw Conflict('La conversación está cerrada');
    if (u.role !== 'admin' && conv.assignedAgentId !== u.id) throw Forbidden('La conversación no está asignada a vos');
    const now = new Date();
    const [m] = await db.insert(messages).values({
      conversationId: id, direction: 'outbound_agent', type: 'text', body,
      status: 'sent', senderAgentId: u.id,
    }).returning();
    await db.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, id));
    bus.publish({ type: 'message:new', conversationId: id, message: m as never });
    try {
      const [ci] = await db.select().from(channelIdentities).where(eq(channelIdentities.id, conv.channelIdentityId));
      if (ci) await enqueueOutbound({ messageId: m!.id, connectionId: conv.connectionId, channel: conv.channel, externalUserId: ci.externalId, text: body });
      await scheduleStale(conv.id);
    } catch (err) { app.log.error(err); }
    return reply.code(201).send(m);
  });
}
