import { startWorkers } from './runtime.js';

const workers = startWorkers();
console.log('workers corriendo: ingest, outbound, scheduler');
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { void Promise.all([workers.ingest.close(), workers.outbound.close(), workers.scheduler.close()]).then(() => process.exit(0)); });
}
