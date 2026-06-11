import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { ZodError } from 'zod';
import type { SessionUser } from '@pys/shared';
import { config } from './core/config.js';
import { HttpError } from './core/errors.js';
import { loadUser } from './core/auth/middleware.js';
import { registerWs } from './core/ws.js';
import { authRoutes } from './modules/auth/routes.js';
import { usersRoutes } from './modules/users/routes.js';
import { conversationsRoutes } from './modules/conversations/routes.js';
import { messagesRoutes } from './modules/messages/routes.js';
import { intakeRoutes } from './modules/intake/routes.js';
import { stubRoutes } from './modules/stubs/routes.js';
import { webhookRoutes } from './modules/webhooks/routes.js';
import { flowsRoutes } from './modules/flows/routes.js';
import { connectionsRoutes } from './modules/connections/routes.js';
import { appointmentsRoutes } from './modules/appointments/routes.js';
import { schedulingRoutes } from './modules/scheduling/routes.js';

declare module 'fastify' {
  interface FastifyRequest { user: SessionUser | null }
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: !config.isProd });
  await app.register(cookie, { secret: config.sessionSecret });
  await app.register(cors, { origin: config.panelOrigin, credentials: true });
  // Rate-limit deshabilitado en tests (DB/estado compartido haría flakear las suites de integración)
  if (!config.isProd && process.env.NODE_ENV === 'test') {
    // no rate-limit en test
  } else {
    await app.register(rateLimit, { max: 100, timeWindow: '1 minute' });
  }

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.message });
    if (err instanceof ZodError) return reply.code(400).send({ error: 'Solicitud inválida', issues: err.issues });
    app.log.error(err);
    return reply.code(500).send({ error: 'Error interno' });
  });

  app.addHook('preHandler', loadUser);

  await app.register(websocket);
  await app.register(registerWs);

  app.get('/health', async () => ({ ok: true }));
  await app.register(authRoutes);
  await app.register(usersRoutes);
  await app.register(conversationsRoutes);
  await app.register(messagesRoutes);
  await app.register(intakeRoutes);
  await app.register(stubRoutes);
  await app.register(webhookRoutes);
  await app.register(flowsRoutes);
  await app.register(connectionsRoutes);
  await app.register(appointmentsRoutes);
  await app.register(schedulingRoutes);
  return app;
}
