import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 60000,
    env: {
      DATABASE_URL: 'postgres://pys:pys@localhost:5432/pys',
      REDIS_URL: 'redis://localhost:6379',
      SESSION_SECRET: 'test-secret',
      NODE_ENV: 'test',
      INGEST_DEBOUNCE_MS: '50',
      STALE_MS: '300',
      CHANNELS_SIM: 'true',
      CHANNELS_VERIFY_SIGNATURE: 'false',
      // Tests nunca usan IA real: stubPolicy determinista, independiente de un
      // OPENAI_API_KEY que pudiera estar exportado en el entorno del shell.
      AI_ENABLED: 'false',
      // FlowPolicy off por defecto en tests; los e2e de flujo lo activan por archivo.
      FLOW_ENABLED: 'false',
      CHANNELS_TOKEN_KEY: '0000000000000000000000000000000000000000000000000000000000000000',
    },
  },
});
