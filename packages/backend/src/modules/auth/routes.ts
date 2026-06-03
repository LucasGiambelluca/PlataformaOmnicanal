import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, and, isNull } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { verifyPassword } from '../../core/auth/password.js';
import { createSession, destroySession } from '../../core/auth/session.js';
import { SESSION_COOKIE, requireAuth } from '../../core/auth/middleware.js';
import { Unauthorized } from '../../core/errors.js';
import { config } from '../../core/config.js';

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const isTest = process.env.NODE_ENV === 'test';

export async function authRoutes(app: FastifyInstance) {
  app.post('/auth/login', { config: { rateLimit: { max: isTest ? 1000 : 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { email, password } = loginSchema.parse(req.body);
    const [u] = await db.select().from(users)
      .where(and(eq(users.email, email), eq(users.active, true), isNull(users.deletedAt)));
    if (!u || !(await verifyPassword(u.passwordHash, password))) throw Unauthorized('Credenciales inválidas');
    const sid = await createSession({ id: u.id, role: u.role, nombre: u.nombre });
    reply.setCookie(SESSION_COOKIE, sid, {
      httpOnly: true, secure: config.isProd, sameSite: 'lax', path: '/', maxAge: 12 * 60 * 60,
    });
    return { id: u.id, role: u.role, nombre: u.nombre };
  });

  app.post('/auth/logout', async (req, reply) => {
    const sid = req.cookies[SESSION_COOKIE];
    if (sid) await destroySession(sid);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/auth/me', async (req) => requireAuth(req));
}
