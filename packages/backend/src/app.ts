import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import { config } from './core/config.js';
import { HttpError } from './core/errors.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: !config.isProd });
  await app.register(cookie, { secret: config.sessionSecret });
  await app.register(cors, { origin: config.panelOrigin, credentials: true });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.message });
    app.log.error(err);
    return reply.code(500).send({ error: 'Error interno' });
  });

  app.get('/health', async () => ({ ok: true }));
  return app;
}
