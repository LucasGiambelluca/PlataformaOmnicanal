import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PROVIDERS, CHANNELS } from '@pys/shared';
import { requireCan } from '../../core/auth/middleware.js';
import { BadRequest } from '../../core/errors.js';
import { listConnections, createConnection, updateConnection, removeConnection, recordTest, getConnectionById, getCredsByConnection } from '../../channels/connections.js';
import { testConnection } from '../../channels/test-connection.js';

const whatsappCreds = z.object({ phoneNumberId: z.string().min(1), accessToken: z.string().min(1), verifyToken: z.string().min(1), appSecret: z.string().min(1) });
const metaCreds = z.object({ pageAccessToken: z.string().min(1), pageId: z.string().min(1), igAccountId: z.string().optional(), verifyToken: z.string().min(1), appSecret: z.string().min(1) });
const tiktokCreds = z.object({ appKey: z.string().min(1), appSecret: z.string().min(1), accessToken: z.string().min(1) });

function credsSchema(channel: string) {
  if (channel === 'whatsapp') return whatsappCreds;
  if (channel === 'instagram' || channel === 'messenger') return metaCreds;
  if (channel === 'tiktok') return tiktokCreds;
  throw BadRequest('canal inválido');
}

export async function connectionsRoutes(app: FastifyInstance) {
  app.get('/connections', async (req) => {
    requireCan(req, 'config:global');
    return listConnections();
  });

  app.post('/connections', async (req) => {
    requireCan(req, 'config:global');
    const base = z.object({
      channel: z.enum(CHANNELS), provider: z.enum(PROVIDERS), label: z.string().min(1),
      isActive: z.boolean().default(false), flowId: z.string().uuid().nullable().default(null),
      creds: z.record(z.string()),
    }).parse(req.body);
    const creds = credsSchema(base.channel).parse(base.creds);
    const row = await createConnection({ channel: base.channel, provider: base.provider, label: base.label, creds, isActive: base.isActive, flowId: base.flowId });
    const t = await testConnection(base.channel, creds);
    await recordTest(row.id, t.ok, t.error ?? null);
    return (await listConnections()).find((s) => s.id === row.id);
  });

  app.put('/connections/:id', async (req) => {
    requireCan(req, 'config:global');
    const { id } = req.params as { id: string };
    const existing = await getConnectionById(id);
    if (!existing) throw BadRequest('conexión inexistente');
    const body = z.object({
      label: z.string().min(1).optional(), isActive: z.boolean().optional(),
      flowId: z.string().uuid().nullable().optional(), creds: z.record(z.string()).optional(),
    }).parse(req.body);
    const parsedCreds = body.creds ? credsSchema(existing.channel).parse(body.creds) : undefined;
    await updateConnection(id, { label: body.label, isActive: body.isActive, flowId: body.flowId, creds: parsedCreds });
    if (parsedCreds) {
      const t = await testConnection(existing.channel, parsedCreds);
      await recordTest(id, t.ok, t.error ?? null);
    }
    return (await listConnections()).find((s) => s.id === id);
  });

  app.post('/connections/:id/test', async (req) => {
    requireCan(req, 'config:global');
    const { id } = req.params as { id: string };
    const conn = await getConnectionById(id);
    const creds = await getCredsByConnection(id);
    if (!conn || !creds) throw BadRequest('sin credenciales guardadas');
    const t = await testConnection(conn.channel, creds);
    await recordTest(id, t.ok, t.error ?? null);
    return (await listConnections()).find((s) => s.id === id);
  });

  app.delete('/connections/:id', async (req, reply) => {
    requireCan(req, 'config:global');
    const { id } = req.params as { id: string };
    await removeConnection(id);
    return reply.code(204).send();
  });
}
