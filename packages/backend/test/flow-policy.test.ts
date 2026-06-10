import { describe, it, expect, beforeEach } from 'vitest';
import type { FlowDefinition, Conversation } from '@pys/shared';
import { createFlowPolicy } from '../src/engine/flow/flow-policy.js';
import { InMemoryFlowDataSource } from '../src/engine/flow/data-source.js';
import { registerExecutors } from '../src/engine/flow/bootstrap.js';

beforeEach(() => registerExecutors());

const conv = { id: 'c1', channel: 'whatsapp', state: 'nuevo' } as unknown as Conversation;
function msg(body: string) { return { id: 'm', conversationId: 'c1', direction: 'inbound', type: 'text', body, mediaUrl: null, externalId: null, status: 'received', senderAgentId: null, createdAt: '' } as never; }

const flow: FlowDefinition = {
  id: 'f1', name: 'saludo', trigger: { channel: 'whatsapp', type: 'channel' },
  isActive: true, isDefault: true, version: 1,
  nodes: [
    { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
    { id: 'n1', type: 'message', data: { text: 'Hola, contame tu caso' }, position: { x: 0, y: 0 } },
  ],
  edges: [{ id: 'e0', source: 'n0', target: 'n1' }],
};

describe('FlowPolicy', () => {
  it('ejecuta el flujo activo y devuelve las Actions', async () => {
    const policy = createFlowPolicy(new InMemoryFlowDataSource([flow]));
    const d = await policy.decide({ conversation: conv, newMessages: [msg('hola')] });
    expect(d.actions).toContainEqual({ kind: 'reply', text: 'Hola, contame tu caso' });
  });
  it('sin flujo activo no hace nada', async () => {
    const policy = createFlowPolicy(new InMemoryFlowDataSource([]));
    const d = await policy.decide({ conversation: conv, newMessages: [msg('hola')] });
    expect(d.actions).toEqual([]);
  });
  it('si el engine lanza, degrada a handoff y persiste status error', async () => {
    const broken: FlowDefinition = { ...flow, nodes: [], edges: [] }; // sin start node → advance lanza
    const ds = new InMemoryFlowDataSource([broken]);
    const policy = createFlowPolicy(ds);
    const d = await policy.decide({ conversation: conv, newMessages: [msg('hola')] });
    expect(d.actions.some((a) => a.kind === 'handoff')).toBe(true);
    const st = await ds.getOrCreateExecution('c1', 'f1');
    expect(st.status).toBe('error');
  });

  it('inyecta aiClientFactory y el orquestador rutea', async () => {
    const orchFlow: FlowDefinition = {
      id: 'f2', name: 'orq', trigger: { channel: 'whatsapp', type: 'channel' as const },
      isActive: true, isDefault: true, version: 1,
      nodes: [
        { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
        { id: 'orq', type: 'aiOrchestrator', data: { apiKey: 'sk', systemPrompt: 's', intents: [{ handle: 'a', description: 'x' }, { handle: 'b', description: 'y' }] }, position: { x: 0, y: 0 } },
        { id: 'ma', type: 'message', data: { text: 'rama A' }, position: { x: 0, y: 0 } },
        { id: 'mb', type: 'message', data: { text: 'rama B' }, position: { x: 0, y: 0 } },
      ],
      edges: [
        { id: 'e0', source: 'n0', target: 'orq' },
        { id: 'e1', source: 'orq', target: 'ma', sourceHandle: 'a' },
        { id: 'e2', source: 'orq', target: 'mb', sourceHandle: 'b' },
      ],
    };
    const fakeClient = {
      classify: async () => { throw new Error(); },
      transcribe: async () => '',
      describeImage: async () => '',
      chooseOne: async () => 'b',
    };
    const policy = createFlowPolicy(new InMemoryFlowDataSource([orchFlow]), undefined, () => fakeClient);
    const d = await policy.decide({ conversation: { id: 'c9', channel: 'whatsapp', state: 'nuevo' } as never, newMessages: [msg('hola')] });
    expect(d.actions).toContainEqual({ kind: 'reply', text: 'rama B' });
  });
});
