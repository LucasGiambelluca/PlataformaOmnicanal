import { describe, it, expect } from 'vitest';
import type { FlowDefinition } from '@pys/shared';
import { InMemoryFlowDataSource } from '../src/engine/flow/data-source.js';

const flow: FlowDefinition = {
  id: 'f1', name: 'f', trigger: { channel: 'whatsapp', type: 'channel' },
  isActive: true, isDefault: true, version: 1, nodes: [], edges: [],
};

describe('InMemoryFlowDataSource', () => {
  it('encuentra el flujo activo por canal y cae al default global', async () => {
    const ds = new InMemoryFlowDataSource([flow]);
    expect((await ds.findActiveFlow(null, 'whatsapp', null))?.id).toBe('f1');
    // default es fallback global: sirve para canales sin flujo propio
    expect((await ds.findActiveFlow(null, 'instagram', null))?.id).toBe('f1');
    // sin default ni flujo del canal → null
    const noDefault = new InMemoryFlowDataSource([{ ...flow, isDefault: false, trigger: { channel: 'whatsapp', type: 'channel' as const } }]);
    expect(await noDefault.findActiveFlow(null, 'instagram', null)).toBe(null);
  });
  it('crea y reusa la ejecucion por conversacion', async () => {
    const ds = new InMemoryFlowDataSource([flow]);
    const e1 = await ds.getOrCreateExecution('c1', 'f1');
    e1.currentNodeId = 'n5';
    await ds.saveExecution('c1', e1);
    const e2 = await ds.getOrCreateExecution('c1', 'f1');
    expect(e2.currentNodeId).toBe('n5');
  });
});
