import { describe, it, expect } from 'vitest';
import { can } from './permissions.js';

describe('can()', () => {
  it('admin puede todo', () => {
    expect(can('admin', 'users:manage')).toBe(true);
    expect(can('admin', 'metrics:global')).toBe(true);
  });
  it('agente puede atender pero no gestionar', () => {
    expect(can('agente', 'conversation:take')).toBe(true);
    expect(can('agente', 'intake:write')).toBe(true);
    expect(can('agente', 'metrics:own')).toBe(true);
  });
  it('agente NO puede admin-only', () => {
    expect(can('agente', 'users:manage')).toBe(false);
    expect(can('agente', 'metrics:global')).toBe(false);
    expect(can('agente', 'conversation:reassign')).toBe(false);
  });
});
