import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { setMateriaExec, setViabilidadExec, setFollowUpExec, setStateExec, handoffExec, closeExec } from '../src/engine/flow/executors/legal.js';
import type { ExecutorContext } from '../src/engine/flow/types.js';

const conv = { id: 'c1', state: 'calificando' } as unknown as Conversation;
const ctx: ExecutorContext = { context: {}, input: '', conversation: conv, resuming: false };
function node(type: string, data: Record<string, unknown>): FlowNode {
  return { id: 'n', type: type as FlowNode['type'], data, position: { x: 0, y: 0 } };
}

describe('executors legales', () => {
  it('setMateria emite Action setMateria', async () => {
    expect((await setMateriaExec.run(node('setMateria', { materia: 'jubilaciones' }), ctx)).actions)
      .toEqual([{ kind: 'setMateria', materia: 'jubilaciones' }]);
  });
  it('setViabilidad emite Action setViabilidad', async () => {
    expect((await setViabilidadExec.run(node('setViabilidad', { viabilidad: 'media' }), ctx)).actions)
      .toEqual([{ kind: 'setViabilidad', viabilidad: 'media' }]);
  });
  it('setFollowUp emite Action setFollowUp', async () => {
    expect((await setFollowUpExec.run(node('setFollowUp', { followUp: 'interesado' }), ctx)).actions)
      .toEqual([{ kind: 'setFollowUp', followUp: 'interesado' }]);
  });
  it('setState emite Action setState', async () => {
    expect((await setStateExec.run(node('setState', { state: 'viable' }), ctx)).actions)
      .toEqual([{ kind: 'setState', state: 'viable' }]);
  });
  it('handoff emite Action handoff', async () => {
    expect((await handoffExec.run(node('handoff', { reason: 'listo' }), ctx)).actions)
      .toEqual([{ kind: 'handoff', reason: 'listo' }]);
  });
  it('close emite Action close y marca end', async () => {
    const r = await closeExec.run(node('close', {}), ctx);
    expect(r.actions).toEqual([{ kind: 'close' }]);
    expect(r.end).toBe(true);
  });
});
