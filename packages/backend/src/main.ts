import { buildApp } from './app.js';
import { config } from './core/config.js';

const app = await buildApp();
app.listen({ port: config.port, host: '0.0.0.0' })
  .then((addr) => app.log.info(`backend on ${addr}`))
  .catch((e) => { app.log.error(e); process.exit(1); });
