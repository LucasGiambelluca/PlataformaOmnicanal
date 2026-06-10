import { describe, it, expect, beforeEach } from 'vitest';
import type { FlowDefinition } from '@pys/shared';
import { advance } from '../src/engine/flow/engine.js';
import { register, clearRegistry } from '../src/engine/flow/registry.js';
import type { ExecutionState } from '../src/engine/flow/types.js';
import type { Conversation } from '@pys/shared';

const conv = { id: 'c1', state: 'nuevo' } as unknown as Conversation;
function freshState(): ExecutionState {
  return { currentNodeId: null, awaitingInput: false, status: 'active', context: {} };
}

beforeEach(() => {
  clearRegistry();
  register({ type: 'start', run: () => ({}) });
  register({ type: 'message', run: (n) => ({ actions: [{ kind: 'reply', text: n.data.text as string }] }) });
});

const flow: FlowDefinition = {
  id: 'f1', name: 'f', trigger: { channel: 'whatsapp', type: 'channel' },
  isActive: true, isDefault: true, version: 1,
  nodes: [
    { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
    { id: 'n1', type: 'message', data: { text: 'hola' }, position: { x: 0, y: 0 } },
  ],
  edges: [{ id: 'e0', source: 'n0', target: 'n1' }],
};

describe('flow engine advance', () => {
  it('arranca en start, fluye al message y emite reply', async () => {
    const state = freshState();
    const res = await advance(flow, state, '', conv);
    expect(res.actions).toContainEqual({ kind: 'reply', text: 'hola' });
    expect(state.status).toBe('completed');
  });

  it('lanza si excede el limite de iteraciones (ciclo)', async () => {
    const loop: FlowDefinition = { ...flow,
      nodes: [{ id: 'a', type: 'start', data: {}, position: { x: 0, y: 0 } }],
      edges: [{ id: 'e', source: 'a', target: 'a' }] };
    await expect(advance(loop, freshState(), '', conv)).rejects.toThrow(/max iterations/i);
  });

  it('resume: nodo waitForInput re-entra con resuming, guarda input y sigue', async () => {
    register({ type: 'question', run: (n, ctx) => ctx.resuming
      ? { context: { [n.data.varName as string]: ctx.input } }
      : { actions: [{ kind: 'reply', text: n.data.text as string }], waitForInput: true } });
    const qFlow: FlowDefinition = { ...flow,
      nodes: [
        { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
        { id: 'q1', type: 'question', data: { text: '¿nombre?', varName: 'nombre' }, position: { x: 0, y: 0 } },
        { id: 'n2', type: 'message', data: { text: 'gracias' }, position: { x: 0, y: 0 } },
      ],
      edges: [
        { id: 'e0', source: 'n0', target: 'q1' },
        { id: 'e1', source: 'q1', target: 'n2' },
      ],
    };
    const state = freshState();
    // turno 1: pregunta y espera
    const r1 = await advance(qFlow, state, '', conv);
    expect(r1.actions).toEqual([{ kind: 'reply', text: '¿nombre?' }]);
    expect(state.awaitingInput).toBe(true);
    expect(state.currentNodeId).toBe('q1');
    // turno 2: re-entra, consume input, sigue al message
    const r2 = await advance(qFlow, state, 'Ana', conv);
    expect(r2.actions).toEqual([{ kind: 'reply', text: 'gracias' }]);
    expect(state.context).toEqual({ nombre: 'Ana' });
    expect(state.status).toBe('completed');
  });
});
