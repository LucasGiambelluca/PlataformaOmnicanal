import type { Role } from './enums.js';

export const ACTIONS = [
  'inbox:view', 'conversation:take', 'conversation:respond', 'conversation:close',
  'conversation:reassign', 'intake:write', 'metrics:own', 'metrics:global',
  'users:manage', 'users:linkPhone', 'config:global',
  'agenda:view', 'agenda:manageOwn',
] as const;
export type Action = (typeof ACTIONS)[number];

const AGENT_ALLOWED: ReadonlySet<Action> = new Set<Action>([
  'inbox:view', 'conversation:take', 'conversation:respond', 'conversation:close',
  'intake:write', 'metrics:own',
  'agenda:view', 'agenda:manageOwn',
]);

export function can(role: Role, action: Action): boolean {
  if (role === 'admin') return true;
  return AGENT_ALLOWED.has(action);
}
