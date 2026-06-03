import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, isNull } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { hashPassword } from '../../core/auth/password.js';
import { requireRole } from '../../core/auth/middleware.js';
import { ROLES, OFFICES } from '@pys/shared';

const createSchema = z.object({
  role: z.enum(ROLES), nombre: z.string().min(1), email: z.string().email(),
  password: z.string().min(4), phone: z.string().optional(), office: z.enum(OFFICES).optional(),
});
const updateSchema = z.object({
  nombre: z.string().min(1).optional(), phone: z.string().nullable().optional(),
  office: z.enum(OFFICES).nullable().optional(), active: z.boolean().optional(),
});

export async function usersRoutes(app: FastifyInstance) {
  app.get('/users', async (req) => {
    requireRole(req, 'admin');
    return db.select({
      id: users.id, role: users.role, nombre: users.nombre, email: users.email,
      phone: users.phone, office: users.office, active: users.active, createdAt: users.createdAt,
    }).from(users).where(isNull(users.deletedAt));
  });

  app.post('/users', async (req, reply) => {
    requireRole(req, 'admin');
    const b = createSchema.parse(req.body);
    const [u] = await db.insert(users).values({
      role: b.role, nombre: b.nombre, email: b.email,
      passwordHash: await hashPassword(b.password), phone: b.phone, office: b.office,
    }).returning({ id: users.id, role: users.role, nombre: users.nombre, email: users.email,
      phone: users.phone, office: users.office, active: users.active, createdAt: users.createdAt });
    return reply.code(201).send(u);
  });

  app.patch('/users/:id', async (req, reply) => {
    requireRole(req, 'admin');
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = updateSchema.parse(req.body);
    const [u] = await db.update(users).set({ ...b }).where(eq(users.id, id))
      .returning({ id: users.id, role: users.role, nombre: users.nombre, email: users.email,
        phone: users.phone, office: users.office, active: users.active, createdAt: users.createdAt });
    if (!u) return reply.code(404).send({ error: 'No encontrado' });
    return u;
  });
}
