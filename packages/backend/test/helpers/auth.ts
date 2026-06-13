import type { FastifyInstance } from 'fastify';
import { db } from '../../src/db/client.js';
import { users } from '../../src/db/schema.js';
import { hashPassword } from '../../src/core/auth/password.js';

/**
 * Inserts a seeded admin user (admin@pys.com / prats1234) and logs in via
 * POST /auth/login. Returns the full `cookie` header string ready to pass
 * as `headers: { cookie }` in app.inject() calls.
 */
export async function loginAsAdmin(app: FastifyInstance): Promise<string> {
  const email = 'admin@pys.com';
  const password = 'prats1234';
  await db.insert(users).values({
    role: 'admin',
    nombre: 'Admin',
    email,
    passwordHash: await hashPassword(password),
  });
  const res = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password },
  });
  const sid = res.cookies.find((c) => c.name === 'pys_sid')?.value;
  if (!sid) throw new Error('loginAsAdmin: no pys_sid cookie in response');
  return `pys_sid=${sid}`;
}
