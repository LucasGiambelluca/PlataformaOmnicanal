import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, desc } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { messages, conversations } from '../../db/schema.js';
import { bus } from '../../core/events.js';
import { config } from '../../core/config.js';

export async function internalRoutes(app: FastifyInstance) {
  if (config.isProd) return;
  app.post('/internal/notify', async (req) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.body);
    const [m] = await db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(desc(messages.createdAt)).limit(1);
    const [c] = await db.select().from(conversations).where(eq(conversations.id, conversationId));
    if (m) bus.publish({ type: 'message:new', conversationId, message: m as never });
    if (c) bus.publish({ type: 'conversation:updated', conversation: c as never });
    return { ok: true };
  });
}
