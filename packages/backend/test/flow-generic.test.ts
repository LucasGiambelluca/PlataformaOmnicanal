import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { startExec, messageExec, questionExec, conditionExec, switchExec, keywordExec } from '../src/engine/flow/executors/generic.js';
import type { ExecutorContext } from '../src/engine/flow/types.js';

const conv = { id: 'c1', state: 'nuevo' } as unknown as Conversation;
function ctx(p: Partial<ExecutorContext>): ExecutorContext {
  return { context: {}, input: '', conversation: conv, resuming: false, ...p };
}
function node(type: string, data: Record<string, unknown>): FlowNode {
  return { id: 'n', type: type as FlowNode['type'], data, position: { x: 0, y: 0 } };
}

describe('executors genericos', () => {
  it('message emite reply interpolando {{var}}', async () => {
    const r = await messageExec.run(node('message', { text: 'hola {{nombre}}' }), ctx({ context: { nombre: 'Ana' } }));
    expect(r.actions).toEqual([{ kind: 'reply', text: 'hola Ana' }]);
  });
  it('question primera visita emite texto y espera input', async () => {
    const r = await questionExec.run(node('question', { text: '¿materia?', varName: 'q' }), ctx({ resuming: false }));
    expect(r.waitForInput).toBe(true);
    expect(r.actions).toEqual([{ kind: 'reply', text: '¿materia?' }]);
  });
  it('question al resumir guarda el input en la var y avanza', async () => {
    const r = await questionExec.run(node('question', { text: '¿materia?', varName: 'q' }), ctx({ resuming: true, input: 'jubilacion' }));
    expect(r.waitForInput).toBeFalsy();
    expect(r.context).toEqual({ q: 'jubilacion' });
  });
  it('condition contains ramifica true/false', async () => {
    const t = await conditionExec.run(node('condition', { varName: 'q', op: 'contains', value: 'jub' }), ctx({ context: { q: 'jubilacion' } }));
    expect(t.branch).toBe('true');
    const f = await conditionExec.run(node('condition', { varName: 'q', op: 'contains', value: 'xyz' }), ctx({ context: { q: 'jubilacion' } }));
    expect(f.branch).toBe('false');
  });
  it('switch ramifica por case y cae a default', async () => {
    const d = node('switch', { varName: 'm', cases: [{ value: 'art', handle: 'art' }] });
    expect((await switchExec.run(d, ctx({ context: { m: 'art' } }))).branch).toBe('art');
    expect((await switchExec.run(d, ctx({ context: { m: 'otro' } }))).branch).toBe('default');
  });
  it('keyword ramifica por grupo de patrones y cae a none', async () => {
    const d = node('keyword', { groups: [{ handle: 'rechazo', patterns: ['no gracias', '^no\\b'] }] });
    expect((await keywordExec.run(d, ctx({ input: 'no gracias' }))).branch).toBe('rechazo');
    expect((await keywordExec.run(d, ctx({ input: 'dale' }))).branch).toBe('none');
  });
  it('start no emite nada', async () => {
    expect(await startExec.run(node('start', {}), ctx({}))).toEqual({});
  });
  it('question con text vacio espera input sin emitir reply', async () => {
    const r = await questionExec.run(node('question', { text: '', varName: 'q' }), ctx({ resuming: false }));
    expect(r.waitForInput).toBe(true);
    expect(r.actions).toBeUndefined();
  });
});
