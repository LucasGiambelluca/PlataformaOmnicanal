import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { desc, eq, and, ne, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flows, flowExecutions } from '../../db/schema.js';
import { requireCan } from '../../core/auth/middleware.js';
import { NotFound, BadRequest } from '../../core/errors.js';
import { validateGraph } from './validate.js';

const idParam = z.object({ id: z.string().uuid() });
const triggerSchema = z.object({
  channel: z.enum(['whatsapp', 'instagram', 'messenger', 'tiktok']),
  type: z.enum(['channel', 'keyword', 'wildcard']),
  keyword: z.string().optional(),
});
const nodeSchema = z.object({ id: z.string(), type: z.string(), data: z.record(z.unknown()), position: z.object({ x: z.number(), y: z.number() }) });
const edgeSchema = z.object({ id: z.string(), source: z.string(), target: z.string(), sourceHandle: z.string().nullable().optional() });
const upsertSchema = z.object({
  name: z.string().min(1),
  trigger: triggerSchema,
  nodes: z.array(nodeSchema),
  edges: z.array(edgeSchema),
  viewport: z.object({ x: z.number(), y: z.number(), zoom: z.number() }).optional(),
});

export async function flowsRoutes(app: FastifyInstance) {
  app.get('/flows', async (req) => {
    requireCan(req, 'config:global');
    return db.select().from(flows).orderBy(desc(flows.updatedAt));
  });

  app.get('/flows/:id', async (req) => {
    requireCan(req, 'config:global');
    const { id } = idParam.parse(req.params);
    const [f] = await db.select().from(flows).where(eq(flows.id, id));
    if (!f) throw NotFound();
    return f;
  });

  app.post('/flows', async (req) => {
    requireCan(req, 'config:global');
    const body = upsertSchema.parse(req.body);
    const errs = validateGraph(body.nodes as never, body.edges as never);
    if (errs.length) throw BadRequest(`Flujo inválido: ${errs.join('; ')}`);
    const [f] = await db.insert(flows).values({
      name: body.name, trigger: body.trigger, nodes: body.nodes, edges: body.edges,
      viewport: body.viewport, isActive: false, isDefault: false,
    }).returning();
    return f;
  });

  app.put('/flows/:id', async (req) => {
    requireCan(req, 'config:global');
    const { id } = idParam.parse(req.params);
    const body = upsertSchema.parse(req.body);
    const errs = validateGraph(body.nodes as never, body.edges as never);
    if (errs.length) throw BadRequest(`Flujo inválido: ${errs.join('; ')}`);
    const [existing] = await db.select().from(flows).where(eq(flows.id, id));
    if (!existing) throw NotFound();
    if (existing.isActive && (existing.trigger as { channel: string }).channel !== body.trigger.channel) {
      throw BadRequest('No se puede cambiar el canal de un flujo activo; desactivalo primero');
    }
    const [f] = await db.update(flows).set({
      name: body.name, trigger: body.trigger, nodes: body.nodes, edges: body.edges,
      viewport: body.viewport, updatedAt: new Date(),
    }).where(eq(flows.id, id)).returning();
    return f;
  });

  app.delete('/flows/:id', async (req, reply) => {
    requireCan(req, 'config:global');
    const { id } = idParam.parse(req.params);
    const [f] = await db.select().from(flows).where(eq(flows.id, id));
    if (!f) throw NotFound();
    await db.delete(flowExecutions).where(eq(flowExecutions.flowId, id));
    await db.delete(flows).where(eq(flows.id, id));
    return reply.code(204).send();
  });

  app.post('/flows/:id/activate', async (req) => {
    requireCan(req, 'config:global');
    const { id } = idParam.parse(req.params);
    const [target] = await db.select().from(flows).where(eq(flows.id, id));
    if (!target) throw NotFound();
    const ch = (target.trigger as { channel: string }).channel;
    // Desactiva otros flujos del mismo canal en un solo UPDATE.
    await db.update(flows).set({ isActive: false })
      .where(and(ne(flows.id, id), eq(flows.isActive, true), sql`(trigger->>'channel') = ${ch}`))
    const [f] = await db.update(flows).set({ isActive: true }).where(eq(flows.id, id)).returning();
    return f;
  });
}
