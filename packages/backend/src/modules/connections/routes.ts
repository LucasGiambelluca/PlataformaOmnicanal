import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CHANNELS, type Channel } from '@pys/shared';
import { requireCan } from '../../core/auth/middleware.js';
import { BadRequest } from '../../core/errors.js';
import { getCreds, saveConnection, removeConnection, recordTest, listStatus } from '../../channels/connections.js';
import { testConnection } from '../../channels/test-connection.js';

const whatsappSchema = z.object({
  phoneNumberId: z.string().min(1),
  accessToken: z.string().min(1),
  verifyToken: z.string().min(1),
  appSecret: z.string().min(1),
});
const metaSchema = z.object({
  pageAccessToken: z.string().min(1),
  pageId: z.string().min(1),
  igAccountId: z.string().optional(),
  verifyToken: z.string().min(1),
  appSecret: z.string().min(1),
});
const tiktokSchema = z.object({
  appKey: z.string().min(1),
  appSecret: z.string().min(1),
  accessToken: z.string().min(1),
});

function credsSchema(channel: Channel) {
  if (channel === 'whatsapp') return whatsappSchema;
  if (channel === 'instagram' || channel === 'messenger') return metaSchema;
  return tiktokSchema;
}

function isChannel(s: string): s is Channel {
  return (CHANNELS as readonly string[]).includes(s);
}

export async function connectionsRoutes(app: FastifyInstance) {
  app.get('/connections', async (req) => {
    requireCan(req, 'config:global');
    return listStatus();
  });

  app.put('/connections/:channel', async (req) => {
    requireCan(req, 'config:global');
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) throw BadRequest('canal inválido');
    const body = z.object({ creds: credsSchema(channel), isActive: z.boolean().default(false) }).parse(req.body);
    await saveConnection(channel, body.creds, body.isActive);
    const t = await testConnection(channel, body.creds);
    await recordTest(channel, t.ok, t.error ?? null);
    return (await listStatus()).find((s) => s.channel === channel);
  });

  app.post('/connections/:channel/test', async (req) => {
    requireCan(req, 'config:global');
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) throw BadRequest('canal inválido');
    const creds = await getCreds(channel);
    if (!creds) throw BadRequest('sin credenciales guardadas');
    const t = await testConnection(channel, creds);
    await recordTest(channel, t.ok, t.error ?? null);
    return (await listStatus()).find((s) => s.channel === channel);
  });

  app.delete('/connections/:channel', async (req, reply) => {
    requireCan(req, 'config:global');
    const { channel } = req.params as { channel: string };
    if (!isChannel(channel)) throw BadRequest('canal inválido');
    await removeConnection(channel);
    return reply.code(204).send();
  });
}
