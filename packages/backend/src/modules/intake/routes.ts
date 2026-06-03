import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { intakeForms, contacts } from '../../db/schema.js';
import { requireCan } from '../../core/auth/middleware.js';
import { NotFound } from '../../core/errors.js';
import { MATERIAS } from '@pys/shared';

const createSchema = z.object({
  contactId: z.string().uuid().optional(), conversationId: z.string().uuid().optional(),
  materia: z.enum(MATERIAS), nombre: z.string().min(1), dni: z.string().optional(),
  telefono: z.string().optional(), zona: z.string().optional(),
  campos: z.record(z.unknown()).default({}), resumen: z.string().optional(),
  completo: z.boolean().default(false),
});
const updateSchema = createSchema.partial().omit({ contactId: true });

export async function intakeRoutes(app: FastifyInstance) {
  app.post('/intake', async (req, reply) => {
    const u = requireCan(req, 'intake:write');
    const b = createSchema.parse(req.body);
    let contactId = b.contactId;
    if (!contactId) {
      const [c] = await db.insert(contacts).values({ displayName: b.nombre, phone: b.telefono ?? null }).returning();
      contactId = c!.id;
    }
    const [f] = await db.insert(intakeForms).values({ ...b, contactId, createdByAgentId: u.id }).returning();
    return reply.code(201).send(f);
  });

  app.patch('/intake/:id', async (req) => {
    requireCan(req, 'intake:write');
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = updateSchema.parse(req.body);
    const [f] = await db.update(intakeForms).set({ ...b, updatedAt: new Date() })
      .where(eq(intakeForms.id, id)).returning();
    if (!f) throw NotFound();
    return f;
  });

  app.get('/intake/:id', async (req) => {
    requireCan(req, 'intake:write');
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const [f] = await db.select().from(intakeForms).where(eq(intakeForms.id, id));
    if (!f) throw NotFound();
    return f;
  });
}
