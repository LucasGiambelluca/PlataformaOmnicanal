import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function setup() {
  await db.insert(users).values({ role: 'agente', nombre: 'A', email: 'a@pys.com', passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'a@pys.com', password: 'x' } });
  const sid = r.cookies.find((c) => c.name === 'pys_sid')!.value;
  const [c] = await db.insert(contacts).values({ displayName: 'María' }).returning();
  return { sid, contactId: c!.id };
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('intake', () => {
  it('crea ficha sin contactId creando un contacto nuevo (sin violar FK)', async () => {
    const { sid } = await setup();
    const res = await app.inject({ method: 'POST', url: '/intake', cookies: { pys_sid: sid },
      payload: { materia: 'jubilaciones', nombre: 'Nuevo Cliente', telefono: '+5491150000', campos: {} } });
    expect(res.statusCode).toBe(201);
    expect(res.json().contactId).toBeTruthy();
  });
  it('crea ficha con campos jsonb variables', async () => {
    const { sid, contactId } = await setup();
    const res = await app.inject({ method: 'POST', url: '/intake', cookies: { pys_sid: sid },
      payload: { contactId, materia: 'transito', nombre: 'María González', zona: 'GBA',
        campos: { fechaHecho: '2026-03-01', lesiones: 'fractura' }, resumen: 'Accidente.' } });
    expect(res.statusCode).toBe(201);
    expect(res.json().campos.lesiones).toBe('fractura');
  });
});
