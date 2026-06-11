import type { NodeExecutor } from './types.js';

const registry = new Map<string, NodeExecutor>();

export function register(executor: NodeExecutor): void {
  registry.set(executor.type, executor);
}
export function getExecutor(type: string): NodeExecutor {
  const e = registry.get(type);
  if (!e) throw new Error(`Unknown node type: ${type}`);
  return e;
}
export function clearRegistry(): void { registry.clear(); }
