import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { MATERIAS } from '@pys/shared';
import { requireCan } from '../../core/auth/middleware.js';
import { Forbidden } from '../../core/errors.js';
import { db } from '../../db/client.js';
import { users, agentAvailability, materiaAbogado } from '../../db/schema.js';

const availSchema = z.object({
  slotDurationMin: z.number().int().min(5).max(240),
  availability: z.array(z.object({
    weekday: z.number().int().min(0).max(6),
    startMin: z.number().int().min(0).max(1440),
    endMin: z.number().int().min(0).max(1440),
  })),
});
const mapSchema = z.object({
  map: z.array(z.object({ materia: z.enum(MATERIAS), agentId: z.string().uuid() })),
});

export async function schedulingRoutes(app: FastifyInstance) {
  app.get('/scheduling/agents', async (req) => {
    const u = requireCan(req, 'agenda:view');
    const agents = await db.select().from(users).where(eq(users.role, 'agente'));
    const scoped = u.role === 'admin' ? agents : agents.filter((a) => a.id === u.id);
    const avail = await db.select().from(agentAvailability);
    const map = await db.select().from(materiaAbogado);
    return scoped.map((a) => ({
      agentId: a.id, nombre: a.nombre, slotDurationMin: a.slotDurationMin,
      availability: avail.filter((v) => v.agentId === a.id).map((v) => ({ weekday: v.weekday, startMin: v.startMin, endMin: v.endMin })),
      materias: map.filter((m) => m.agentId === a.id).map((m) => m.materia),
    }));
  });

  app.put('/scheduling/agents/:agentId/availability', async (req) => {
    const u = requireCan(req, 'agenda:manageOwn');
    const { agentId } = req.params as { agentId: string };
    const targetId = agentId === 'self' ? u.id : agentId;
    if (u.role !== 'admin' && targetId !== u.id) throw Forbidden();
    const body = availSchema.parse(req.body);
    await db.update(users).set({ slotDurationMin: body.slotDurationMin }).where(eq(users.id, targetId));
    await db.delete(agentAvailability).where(eq(agentAvailability.agentId, targetId));
    if (body.availability.length) {
      await db.insert(agentAvailability).values(body.availability.map((v) => ({ agentId: targetId, ...v })));
    }
    return { ok: true };
  });

  app.put('/scheduling/materia-map', async (req) => {
    requireCan(req, 'config:global');
    const body = mapSchema.parse(req.body);
    await db.delete(materiaAbogado);
    if (body.map.length) await db.insert(materiaAbogado).values(body.map);
    return { ok: true };
  });
}
