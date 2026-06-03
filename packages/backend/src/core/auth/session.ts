import { nanoid } from 'nanoid';
import { redis } from '../redis.js';
import type { SessionUser } from '@pys/shared';

const PREFIX = 'sess:';
const TTL_SECONDS = 12 * 60 * 60;

export async function createSession(user: SessionUser): Promise<string> {
  const sid = nanoid(32);
  await redis.set(PREFIX + sid, JSON.stringify(user), 'EX', TTL_SECONDS);
  return sid;
}

export async function getSession(sid: string): Promise<SessionUser | null> {
  const raw = await redis.get(PREFIX + sid);
  if (!raw) return null;
  await redis.expire(PREFIX + sid, TTL_SECONDS);
  return JSON.parse(raw) as SessionUser;
}

export async function destroySession(sid: string): Promise<void> {
  await redis.del(PREFIX + sid);
}
