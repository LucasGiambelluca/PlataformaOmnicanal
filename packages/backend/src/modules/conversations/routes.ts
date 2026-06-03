import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { desc, eq, and, isNull } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { conversations, contacts, handoffEvents } from '../../db/schema.js';
import { requireAuth, requireCan } from '../../core/auth/middleware.js';
import { NotFound, Conflict } from '../../core/errors.js';
import { bus } from '../../core/events.js';

const idParam = z.object({ id: z.string().uuid() });

async function getConv(id: string) {
  const [c] = await db.select().from(conversations).where(eq(conversations.id, id));
  return c ?? null;
}

export async function conversationsRoutes(app: FastifyInstance) {
  app.get('/conversations', async (req) => {
    requireCan(req, 'inbox:view');
    return db.select({
      id: conversations.id, contactId: conversations.contactId, channel: conversations.channel,
      status: conversations.status, state: conversations.state, materia: conversations.materia,
      viabilidad: conversations.viabilidad, assignedAgentId: conversations.assignedAgentId,
      lastMessageAt: conversations.lastMessageAt, displayName: contacts.displayName,
    }).from(conversations).innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .orderBy(desc(conversations.lastMessageAt));
  });

  app.get('/conversations/:id', async (req) => {
    requireCan(req, 'inbox:view');
    const { id } = idParam.parse(req.params);
    const c = await getConv(id);
    if (!c) throw NotFound();
    return c;
  });

  app.post('/conversations/:id/take', async (req) => {
    const u = requireCan(req, 'conversation:take');
    const { id } = idParam.parse(req.params);
    const [c] = await db.update(conversations)
      .set({ assignedAgentId: u.id, status: 'abierta_humano' })
      .where(and(eq(conversations.id, id), isNull(conversations.assignedAgentId)))
      .returning();
    if (!c) {
      const existing = await getConv(id);
      if (!existing) throw NotFound();
      if (existing.assignedAgentId === u.id) return existing; // idempotent re-take by same agent
      throw Conflict('La conversación ya está asignada a otro agente');
    }
    await db.insert(handoffEvents).values({ conversationId: id, agentId: u.id, action: 'take' });
    bus.publish({ type: 'conversation:updated', conversation: c as never });
    return c;
  });

  app.post('/conversations/:id/release', async (req) => {
    const u = requireCan(req, 'conversation:take');
    const { id } = idParam.parse(req.params);
    const [c] = await db.update(conversations)
      .set({ assignedAgentId: null, status: 'en_espera' })
      .where(eq(conversations.id, id)).returning();
    if (!c) throw NotFound();
    await db.insert(handoffEvents).values({ conversationId: id, agentId: u.id, action: 'release' });
    bus.publish({ type: 'conversation:updated', conversation: c as never });
    return c;
  });

  app.post('/conversations/:id/close', async (req) => {
    const u = requireCan(req, 'conversation:close');
    const { id } = idParam.parse(req.params);
    const [c] = await db.update(conversations)
      .set({ status: 'cerrada', closedAt: new Date() })
      .where(eq(conversations.id, id)).returning();
    if (!c) throw NotFound();
    await db.insert(handoffEvents).values({ conversationId: id, agentId: u.id, action: 'close' });
    bus.publish({ type: 'conversation:updated', conversation: c as never });
    return c;
  });

  app.post('/conversations/:id/reassign', async (req) => {
    requireCan(req, 'conversation:reassign');
    const { id } = idParam.parse(req.params);
    const body = z.object({ agentId: z.string().uuid().nullable() }).parse(req.body ?? {});
    requireAuth(req);
    const [c] = await db.update(conversations)
      .set({ assignedAgentId: body.agentId }).where(eq(conversations.id, id)).returning();
    if (!c) throw NotFound();
    bus.publish({ type: 'conversation:updated', conversation: c as never });
    return c;
  });
}
