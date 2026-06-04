import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      DATABASE_URL: 'postgres://pys:pys@localhost:5432/pys',
      REDIS_URL: 'redis://localhost:6379',
      SESSION_SECRET: 'test-secret',
      NODE_ENV: 'test',
      INGEST_DEBOUNCE_MS: '50',
      STALE_MS: '300',
      CHANNELS_SIM: 'true',
      CHANNELS_VERIFY_SIGNATURE: 'false',
    },
  },
});
