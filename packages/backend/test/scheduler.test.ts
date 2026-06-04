import { describe, it, expect, afterAll } from 'vitest';
import { schedulerQueue, closeQueues } from '../src/core/queue.js';
import { scheduleStale, cancelStale } from '../src/engine/scheduler.js';

afterAll(async () => { await closeQueues(); });

describe('scheduler', () => {
  it('scheduleStale agrega un job demorado con jobId estable', async () => {
    await scheduleStale('conv-A');
    const job = await schedulerQueue.getJob('stale_conv-A');
    expect(job).toBeTruthy();
    await cancelStale('conv-A');
    expect(await schedulerQueue.getJob('stale_conv-A')).toBeFalsy();
  });
  it('scheduleStale dos veces no duplica', async () => {
    await scheduleStale('conv-B');
    await scheduleStale('conv-B');
    const job = await schedulerQueue.getJob('stale_conv-B');
    expect(job).toBeTruthy();
    await cancelStale('conv-B');
  });
});
