import { describe, it, expect } from 'vitest';
import { InMemoryFlowDataSource } from '../src/engine/flow/data-source.js';
import type { FlowDefinition } from '@pys/shared';

const mkFlow = (over: Partial<FlowDefinition>): FlowDefinition => ({
  id: 'f', name: 'n', trigger: { channel: 'whatsapp', type: 'channel' }, isActive: true, isDefault: false,
  nodes: [], edges: [], version: 1, ...over,
});

describe('findActiveFlow(connectionId, channel, flowId?)', () => {
  it('usa el flowId de la conexión si está activo', async () => {
    const ds = new InMemoryFlowDataSource([mkFlow({ id: 'asignado' }), mkFlow({ id: 'def', isActive: false, isDefault: true })]);
    const f = await ds.findActiveFlow('conn1', 'whatsapp', 'asignado');
    expect(f!.id).toBe('asignado');
  });
  it('cae al default si flowId es null', async () => {
    const ds = new InMemoryFlowDataSource([mkFlow({ id: 'def', isActive: true, isDefault: true })]);
    const f = await ds.findActiveFlow('conn1', 'whatsapp', null);
    expect(f!.id).toBe('def');
  });
  it('cae al default si el flowId apunta a un flujo inexistente/inactivo', async () => {
    const ds = new InMemoryFlowDataSource([mkFlow({ id: 'def', isActive: true, isDefault: true })]);
    const f = await ds.findActiveFlow('conn1', 'whatsapp', 'borrado');
    expect(f!.id).toBe('def');
  });
});
