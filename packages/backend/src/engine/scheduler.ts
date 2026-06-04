import { schedulerQueue } from '../core/queue.js';
import { config } from '../core/config.js';

export async function scheduleStale(convId: string): Promise<void> {
  const jobId = `stale_${convId}`;
  await schedulerQueue.remove(jobId).catch(() => {});
  await schedulerQueue.add('stale', { convId }, { jobId, delay: config.staleMs, removeOnComplete: true, removeOnFail: true });
}

export async function cancelStale(convId: string): Promise<void> {
  await schedulerQueue.remove(`stale_${convId}`).catch(() => {});
}
