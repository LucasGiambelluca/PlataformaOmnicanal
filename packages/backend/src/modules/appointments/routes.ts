import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, eq, gte } from 'drizzle-orm';
import { requireCan } from '../../core/auth/middleware.js';
import { Forbidden } from '../../core/errors.js';
import { db } from '../../db/client.js';
import { appointments, contacts, users } from '../../db/schema.js';

export async function appointmentsRoutes(app: FastifyInstance) {
  app.get('/appointments', async (req) => {
    const u = requireCan(req, 'agenda:view');
    const q = req.query as { agentId?: string; from?: string };
    const filters = [];
    if (u.role === 'admin') {
      if (q.agentId) filters.push(eq(appointments.agentId, q.agentId));
    } else {
      filters.push(eq(appointments.agentId, u.id));
    }
    if (q.from) filters.push(gte(appointments.scheduledAt, new Date(q.from)));
    const rows = await db.select({
      id: appointments.id, conversationId: appointments.conversationId, contactId: appointments.contactId,
      contactName: contacts.displayName, agentId: appointments.agentId, agentNombre: users.nombre,
      office: appointments.office, scheduledAt: appointments.scheduledAt, durationMin: appointments.durationMin, status: appointments.status,
    }).from(appointments)
      .leftJoin(contacts, eq(contacts.id, appointments.contactId))
      .leftJoin(users, eq(users.id, appointments.agentId))
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(asc(appointments.scheduledAt));
    return rows.map((r) => ({ ...r, scheduledAt: r.scheduledAt.toISOString() }));
  });

  app.post('/appointments/:id/cancel', async (req) => setStatus(req, 'cancelada'));
  app.post('/appointments/:id/complete', async (req) => setStatus(req, 'realizada'));
}

async function setStatus(req: FastifyRequest, status: 'cancelada' | 'realizada') {
  const u = requireCan(req, 'agenda:manageOwn');
  const { id } = req.params as { id: string };
  const [appt] = await db.select().from(appointments).where(eq(appointments.id, id));
  if (!appt) throw Forbidden('cita no encontrada');
  if (u.role !== 'admin' && appt.agentId !== u.id) throw Forbidden();
  await db.update(appointments)
    .set({ status, ...(status === 'cancelada' ? { canceledAt: new Date() } : {}) })
    .where(eq(appointments.id, id));
  return { ok: true, status };
}
