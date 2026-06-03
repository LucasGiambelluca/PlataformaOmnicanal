import type { FastifyRequest } from 'fastify';
import type { Role } from '@pys/shared';
import { can, type Action } from '@pys/shared';
import { getSession } from './session.js';
import { Unauthorized, Forbidden } from '../errors.js';

export const SESSION_COOKIE = 'pys_sid';

export async function loadUser(req: FastifyRequest): Promise<void> {
  const sid = req.cookies[SESSION_COOKIE];
  req.user = sid ? await getSession(sid) : null;
}
export function requireAuth(req: FastifyRequest) {
  if (!req.user) throw Unauthorized();
  return req.user;
}
export function requireRole(req: FastifyRequest, role: Role) {
  const u = requireAuth(req);
  if (u.role !== role) throw Forbidden();
  return u;
}
export function requireCan(req: FastifyRequest, action: Action) {
  const u = requireAuth(req);
  if (!can(u.role, action)) throw Forbidden();
  return u;
}
