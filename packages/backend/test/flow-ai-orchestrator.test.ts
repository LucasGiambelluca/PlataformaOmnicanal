import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { aiOrchestratorExec } from '../src/engine/flow/executors/ai-orchestrator.js';
import type { ExecutorContext } from '../src/engine/flow/types.js';
import type { AiClient } from '../src/ai/types.js';

const conv = { id: 'c1', state: 'calificando' } as unknown as Conversation;
function node(data: Record<string, unknown>): FlowNode {
  return { id: 'n', type: 'aiOrchestrator', data, position: { x: 0, y: 0 } };
}
const baseData = {
  apiKey: 'sk-x', model: 'gpt-4o', systemPrompt: 'Clasificá',
  intents: [{ handle: 'agendar', description: 'quiere turno' }, { handle: 'consulta', description: 'pregunta' }],
  outputVar: 'intent',
};
function fakeFactory(choice: string) {
  const client: AiClient = {
    classify: async () => { throw new Error('no usar'); },
    transcribe: async () => '', describeImage: async () => '',
    chooseOne: async () => choice,
  };
  return () => client;
}

describe('aiOrchestrator executor', () => {
  it('ramifica por la intencion elegida y escribe outputVar', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'quiero un turno', conversation: conv, resuming: false, aiClientFactory: fakeFactory('agendar') };
    const r = await aiOrchestratorExec.run(node(baseData), ctx);
    expect(r.branch).toBe('agendar');
    expect(r.context).toEqual({ intent: 'agendar' });
  });
  it('sin apiKey ramifica a fallback', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'hola', conversation: conv, resuming: false, aiClientFactory: fakeFactory('agendar') };
    const r = await aiOrchestratorExec.run(node({ ...baseData, apiKey: '' }), ctx);
    expect(r.branch).toBe('fallback');
  });
  it('sin factory ramifica a fallback', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'hola', conversation: conv, resuming: false };
    const r = await aiOrchestratorExec.run(node(baseData), ctx);
    expect(r.branch).toBe('fallback');
  });
  it('si el cliente lanza, ramifica a fallback (sin filtrar la key)', async () => {
    const throwing: AiClient = { classify: async () => { throw new Error('x'); }, transcribe: async () => '', describeImage: async () => '', chooseOne: async () => { throw new Error('boom sk-secret'); } };
    const ctx: ExecutorContext = { context: {}, input: 'hola', conversation: conv, resuming: false, aiClientFactory: () => throwing };
    const r = await aiOrchestratorExec.run(node(baseData), ctx);
    expect(r.branch).toBe('fallback');
  });
});
