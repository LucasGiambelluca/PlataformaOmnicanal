import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from './config.js';

export const bullConnection = new Redis(config.redisUrl, { maxRetriesPerRequest: null });

export const ingestQueue = new Queue('ingest', { connection: bullConnection });
export const outboundQueue = new Queue('outbound', { connection: bullConnection });
export const schedulerQueue = new Queue('scheduler', { connection: bullConnection });

export async function scheduleFlush(convId: string): Promise<void> {
  const jobId = `flush_${convId}`;
  await ingestQueue.remove(jobId).catch(() => {});
  await ingestQueue.add('flush', { convId }, { jobId, delay: config.ingestDebounceMs, removeOnComplete: true, removeOnFail: true });
}

export async function enqueueOutbound(data: { messageId: string; connectionId: string | null; channel: string; externalUserId: string; text: string }): Promise<void> {
  await outboundQueue.add('send', data, { attempts: 3, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: true, removeOnFail: false });
}

export async function closeQueues(): Promise<void> {
  await ingestQueue.close();
  await outboundQueue.close();
  await schedulerQueue.close();
  await bullConnection.quit();
}
