import { Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import { bullConnection } from '../core/queue.js';
import { db } from '../db/client.js';
import { conversations, messages } from '../db/schema.js';
import { bus } from '../core/events.js';
import { step } from '../engine/processor.js';
import { getAdapter } from '../channels/registry.js';
import { getConnectionById, getCredsByConnection } from '../channels/connections.js';
import { config } from '../core/config.js';
import { stubPolicy } from '../engine/stub-policy.js';
import { createAiPolicy } from '../engine/ai-policy.js';
import { createOpenAiClient, createOpenAiClientWith } from '../ai/openai-client.js';
import { createFlowPolicy } from '../engine/flow/flow-policy.js';
import { DrizzleFlowDataSource } from '../engine/flow/drizzle-data-source.js';
import { registerExecutors } from '../engine/flow/bootstrap.js';
import { DrizzleSchedulingPort } from '../scheduling/drizzle-scheduling.js';
import type { Policy } from '../engine/policy.js';
import type { Channel, Provider } from '@pys/shared';

export interface Workers { ingest: Worker; outbound: Worker; scheduler: Worker; }

/** FlowPolicy si FLOW_ENABLED; si no, aiPolicy con credenciales o el stub determinista. */
function selectPolicy(): Policy {
  if (config.flowEnabled) {
    registerExecutors();
    const aiClient = config.aiEnabled ? createOpenAiClient() : undefined;
    return createFlowPolicy(new DrizzleFlowDataSource(), aiClient, createOpenAiClientWith, new DrizzleSchedulingPort());
  }
  return config.aiEnabled ? createAiPolicy(createOpenAiClient()) : stubPolicy;
}

export interface OutboundJob { messageId: string; connectionId: string | null; channel: Channel; externalUserId: string; text: string }

export async function runOutbound(data: OutboundJob): Promise<void> {
  const { messageId, connectionId, channel, externalUserId, text } = data;
  const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!m || m.status === 'delivered' || m.status === 'read') return;

  let provider: Provider = channel === 'whatsapp' ? 'cloud_api' : channel === 'tiktok' ? 'tiktok' : 'meta';
  let creds = undefined;
  if (!config.channelsSim && connectionId) {
    const conn = await getConnectionById(connectionId);
    if (conn && conn.isActive) {
      provider = conn.provider;
      creds = (await getCredsByConnection(connectionId)) ?? undefined;
    }
  }
  const res = await getAdapter(channel, provider).send({ channel, externalUserId, text }, creds);
  if (!res.ok) throw new Error(res.error ?? 'send failed');
  await db.update(messages).set({ status: 'delivered', externalId: res.providerMessageId }).where(eq(messages.id, messageId));
  const [upd] = await db.select().from(messages).where(eq(messages.id, messageId));
  bus.publish({ type: 'message:new', conversationId: m.conversationId, message: upd as never });
}

export function startWorkers(policy: Policy = selectPolicy()): Workers {
  const ingest = new Worker('ingest', async (job) => {
    await step(job.data.convId as string, policy);
  }, { connection: bullConnection });

  const outbound = new Worker('outbound', async (job) => {
    await runOutbound(job.data as OutboundJob);
  }, { connection: bullConnection });

  outbound.on('failed', async (job) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      const { messageId } = job.data as { messageId: string };
      await db.update(messages).set({ status: 'failed' }).where(eq(messages.id, messageId));
      const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
      if (m) bus.publish({ type: 'message:new', conversationId: m.conversationId, message: m as never });
    }
  });

  const scheduler = new Worker('scheduler', async (job) => {
    const { convId } = job.data as { convId: string };
    const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
    if (!c || c.status === 'cerrada' || c.state === 'estancada') return;
    await db.update(conversations).set({ state: 'estancada' }).where(eq(conversations.id, convId));
    const [upd] = await db.select().from(conversations).where(eq(conversations.id, convId));
    if (upd) bus.publish({ type: 'conversation:updated', conversation: upd as never });
  }, { connection: bullConnection });

  return { ingest, outbound, scheduler };
}

export async function stopWorkers(w: Workers): Promise<void> {
  await Promise.all([w.ingest.close(), w.outbound.close(), w.scheduler.close()]);
}
