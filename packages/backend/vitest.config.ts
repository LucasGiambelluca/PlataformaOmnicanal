import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    env: {
      DATABASE_URL: 'postgres://pys:pys@localhost:5432/pys',
      REDIS_URL: 'redis://localhost:6379',
      SESSION_SECRET: 'test-secret',
      NODE_ENV: 'test',
    },
  },
});
