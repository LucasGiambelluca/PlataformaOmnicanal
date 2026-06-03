import type { FastifyInstance } from 'fastify';
import { desc, lt, eq, and } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { appointments, legalsurfOrders, conversations, contacts } from '../../db/schema.js';
import { requireCan } from '../../core/auth/middleware.js';

export async function stubRoutes(app: FastifyInstance) {
  app.get('/appointments', async (req) => {
    requireCan(req, 'inbox:view');
    return db.select().from(appointments).orderBy(desc(appointments.scheduledAt));
  });

  app.get('/legalsurf/orders', async (req) => {
    requireCan(req, 'inbox:view');
    return db.select().from(legalsurfOrders).orderBy(desc(legalsurfOrders.createdAt));
  });

  app.get('/leads/stale', async (req) => {
    requireCan(req, 'inbox:view');
    const cutoff = new Date(Date.now() - 72 * 60 * 60 * 1000);
    return db.select({
      conversationId: conversations.id, nombre: contacts.displayName,
      phone: contacts.phone, lastContactAt: conversations.lastMessageAt, materia: conversations.materia,
    }).from(conversations).innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(and(lt(conversations.lastMessageAt, cutoff), eq(conversations.status, 'en_espera')))
      .orderBy(conversations.lastMessageAt);
  });

  app.get('/metrics/own', async (req) => {
    requireCan(req, 'metrics:own');
    return { conversacionesTomadas: 0, citasAgendadas: 0 };
  });
  app.get('/metrics/global', async (req) => {
    requireCan(req, 'metrics:global');
    return { totalConversaciones: 0, porCanal: {}, porMateria: {} };
  });
}
