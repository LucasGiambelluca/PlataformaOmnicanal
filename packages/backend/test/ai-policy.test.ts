import { describe, it, expect } from 'vitest';
import type { Conversation, Message } from '@pys/shared';
import type { AiClient, Classification, ClassifyInput } from '../src/ai/types.js';
import { createAiPolicy } from '../src/engine/ai-policy.js';
import { templates } from '../src/ai/templates.js';

function conv(p: Partial<Conversation> = {}): Conversation {
  return { id: 'c1', contactId: 'k1', channelIdentityId: 'i1', channel: 'whatsapp', status: 'bot', state: 'calificando', materia: null, viabilidad: null, followUp: null, assignedAgentId: null, lastMessageAt: '', createdAt: '', closedAt: null, ...p } as Conversation;
}
function msg(p: Partial<Message>): Message {
  return { id: 'm', conversationId: 'c1', direction: 'inbound', type: 'text', body: '', mediaUrl: null, externalId: null, status: 'received', senderAgentId: null, createdAt: '', ...p } as Message;
}
const base: Classification = { materia: 'transito', viabilidad: 'media', followUp: 'interesado', decision: 'offer_meeting', clarifyText: null, reason: 'r' };

function fakeClient(classification: Classification | (() => Promise<Classification>), spy?: { input?: ClassifyInput }): AiClient {
  return {
    classify: async (input) => { if (spy) spy.input = input; return typeof classification === 'function' ? classification() : classification; },
    transcribe: async () => 'audio-transcrito',
    describeImage: async () => 'imagen-descrita',
    chooseOne: async () => 'fallback',
  };
}
function texts(actions: { kind: string }[]): string[] {
  return actions.filter((a): a is { kind: 'reply'; text: string } => a.kind === 'reply').map((a) => a.text);
}

describe('createAiPolicy — mapeo decision → Action[]', () => {
  it('greet: saludo + setState calificando', async () => {
    const p = createAiPolicy(fakeClient({ ...base, decision: 'greet', materia: 'desconocida', viabilidad: 'indeterminada' }));
    const d = await p.decide({ conversation: conv({ state: 'nuevo' }), newMessages: [msg({ body: 'hola' })] });
    expect(texts(d.actions)).toContain(templates.saludo);
    expect(d.actions).toContainEqual({ kind: 'setState', state: 'calificando' });
  });

  it('ask_more: usa clarifyText (texto libre), NO template', async () => {
    const p = createAiPolicy(fakeClient({ ...base, decision: 'ask_more', clarifyText: '¿En qué fecha fue el accidente?' }));
    const d = await p.decide({ conversation: conv(), newMessages: [msg({ body: 'me chocaron' })] });
    expect(texts(d.actions)).toContain('¿En qué fecha fue el accidente?');
    expect(texts(d.actions)).not.toContain(templates.saludo);
  });

  it('offer_meeting: template viable + materia/viabilidad/followUp + setState viable', async () => {
    const p = createAiPolicy(fakeClient({ ...base, decision: 'offer_meeting', materia: 'despidos', viabilidad: 'alta' }));
    const d = await p.decide({ conversation: conv(), newMessages: [msg({ body: 'me despidieron' })] });
    expect(texts(d.actions)).toContain(templates.viable);
    expect(d.actions).toContainEqual({ kind: 'setMateria', materia: 'despidos' });
    expect(d.actions).toContainEqual({ kind: 'setViabilidad', viabilidad: 'alta' });
    expect(d.actions).toContainEqual({ kind: 'setFollowUp', followUp: 'interesado' });
    expect(d.actions).toContainEqual({ kind: 'setState', state: 'viable' });
  });

  it('reject: cierre amable + followUp rechazo + close', async () => {
    const p = createAiPolicy(fakeClient({ ...base, decision: 'reject' }));
    const d = await p.decide({ conversation: conv(), newMessages: [msg({ body: 'no me interesa' })] });
    expect(texts(d.actions)).toContain(templates.cierreAmable);
    expect(d.actions).toContainEqual({ kind: 'setFollowUp', followUp: 'rechazo' });
    expect(d.actions).toContainEqual({ kind: 'close' });
  });

  it('hostile_close: template hostil + followUp hostil + close', async () => {
    const p = createAiPolicy(fakeClient({ ...base, decision: 'hostile_close' }));
    const d = await p.decide({ conversation: conv(), newMessages: [msg({ body: 'son unos garcas' })] });
    expect(texts(d.actions)).toContain(templates.hostil);
    expect(d.actions).toContainEqual({ kind: 'setFollowUp', followUp: 'hostil' });
    expect(d.actions).toContainEqual({ kind: 'close' });
  });

  it('handoff: template derivacion + handoff(reason)', async () => {
    const p = createAiPolicy(fakeClient({ ...base, decision: 'handoff', reason: 'fuera de materias' }));
    const d = await p.decide({ conversation: conv(), newMessages: [msg({ body: 'quiero divorciarme' })] });
    expect(texts(d.actions)).toContain(templates.derivacion);
    expect(d.actions.some((a) => a.kind === 'handoff' && a.reason === 'fuera de materias')).toBe(true);
  });
});

describe('createAiPolicy — emisión condicional', () => {
  it('materia desconocida NO emite setMateria', async () => {
    const p = createAiPolicy(fakeClient({ ...base, decision: 'ask_more', materia: 'desconocida', clarifyText: 'contame más' }));
    const d = await p.decide({ conversation: conv(), newMessages: [msg({ body: 'hola' })] });
    expect(d.actions.some((a) => a.kind === 'setMateria')).toBe(false);
  });
  it('viabilidad indeterminada NO emite setViabilidad', async () => {
    const p = createAiPolicy(fakeClient({ ...base, decision: 'ask_more', viabilidad: 'indeterminada', clarifyText: 'contame más' }));
    const d = await p.decide({ conversation: conv(), newMessages: [msg({ body: 'hola' })] });
    expect(d.actions.some((a) => a.kind === 'setViabilidad')).toBe(false);
  });
});

describe('createAiPolicy — errores → handoff', () => {
  it('si classify lanza → [reply(derivacion), handoff]', async () => {
    const p = createAiPolicy(fakeClient(async () => { throw new Error('timeout'); }));
    const d = await p.decide({ conversation: conv(), newMessages: [msg({ body: 'hola' })] });
    expect(texts(d.actions)).toContain(templates.derivacion);
    expect(d.actions.some((a) => a.kind === 'handoff')).toBe(true);
  });
  it('si la validación zod falla → [reply(derivacion), handoff]', async () => {
    const p = createAiPolicy(fakeClient(async () => ({ decision: 'inventado' }) as unknown as Classification));
    const d = await p.decide({ conversation: conv(), newMessages: [msg({ body: 'hola' })] });
    expect(texts(d.actions)).toContain(templates.derivacion);
    expect(d.actions.some((a) => a.kind === 'handoff')).toBe(true);
  });
});

describe('createAiPolicy — multimedia e historial', () => {
  it('audio en newMessages se transcribe y entra al turno', async () => {
    const spy: { input?: ClassifyInput } = {};
    let transcribed = false;
    const client: AiClient = { ...fakeClient({ ...base, decision: 'ask_more', clarifyText: 'ok' }, spy), transcribe: async () => { transcribed = true; return 'me chocaron'; } };
    const p = createAiPolicy(client);
    await p.decide({ conversation: conv(), newMessages: [msg({ type: 'audio', mediaUrl: 'http://x/a.ogg' })] });
    expect(transcribed).toBe(true);
    expect(spy.input?.currentTurn).toContain('me chocaron');
  });
  it('el historial de la conversación se pasa a classify', async () => {
    const spy: { input?: ClassifyInput } = {};
    const p = createAiPolicy(fakeClient({ ...base, decision: 'ask_more', clarifyText: 'ok' }, spy));
    const history: Message[] = [msg({ direction: 'inbound', body: 'hola' }), msg({ direction: 'outbound_bot', body: 'contame tu caso' })];
    await p.decide({ conversation: conv(), newMessages: [msg({ body: 'me chocaron' })], history });
    expect(spy.input?.history.length).toBe(2);
    expect(spy.input?.history.map((t) => t.role)).toEqual(['user', 'assistant']);
  });
});
