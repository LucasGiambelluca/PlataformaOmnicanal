import { describe, it, expect, afterAll } from 'vitest';
import { createSession, getSession, destroySession } from '../src/core/auth/session.js';
import { redis } from '../src/core/redis.js';

afterAll(async () => { await redis.quit(); });

describe('session store', () => {
  it('crea, lee y destruye', async () => {
    const u = { id: 'u1', role: 'agente' as const, nombre: 'Test' };
    const sid = await createSession(u);
    expect(await getSession(sid)).toEqual(u);
    await destroySession(sid);
    expect(await getSession(sid)).toBeNull();
  });
});
