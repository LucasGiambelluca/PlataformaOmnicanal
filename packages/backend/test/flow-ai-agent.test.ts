import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { aiAgentExec } from '../src/engine/flow/executors/ai-agent.js';
import type { ExecutorContext } from '../src/engine/flow/types.js';
import type { AiClient, Classification } from '../src/ai/types.js';

const conv = { id: 'c1', state: 'calificando' } as unknown as Conversation;
const fakeClassification: Classification = { materia: 'transito', viabilidad: 'media', followUp: 'interesado', decision: 'offer_meeting', clarifyText: null, reason: 'test' };
const fakeClient: AiClient = {
  classify: async () => fakeClassification,
  transcribe: async () => '', describeImage: async () => '',
  chooseOne: async () => 'fallback',
};
function node(): FlowNode { return { id: 'n', type: 'aiAgent', data: {}, position: { x: 0, y: 0 } }; }

describe('aiAgent executor', () => {
  it('clasifica y escribe materia/viabilidad/decision al context', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'me chocaron', conversation: conv, resuming: false, aiClient: fakeClient };
    const r = await aiAgentExec.run(node(), ctx);
    expect(r.context).toMatchObject({ materia: 'transito', viabilidad: 'media', decision: 'offer_meeting' });
  });
  it('sin aiClient degrada a handoff', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'hola', conversation: conv, resuming: false };
    const r = await aiAgentExec.run(node(), ctx);
    expect(r.actions?.some((a) => a.kind === 'handoff')).toBe(true);
  });
  it('si classify lanza, degrada a handoff con reason', async () => {
    const failing: AiClient = { classify: async () => { throw new Error('boom'); }, transcribe: async () => '', describeImage: async () => '', chooseOne: async () => 'fallback' };
    const ctx: ExecutorContext = { context: {}, input: 'hola', conversation: conv, resuming: false, aiClient: failing };
    const r = await aiAgentExec.run(node(), ctx);
    const h = r.actions?.find((a) => a.kind === 'handoff');
    expect(h).toBeDefined();
    expect((h as { kind: 'handoff'; reason: string }).reason).toMatch(/ai_agent_error/);
  });
});
