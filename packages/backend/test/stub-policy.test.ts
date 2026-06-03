import { describe, it, expect } from 'vitest';
import { stubPolicy } from '../src/engine/stub-policy.js';
import type { Conversation, Message } from '@pys/shared';

function conv(p: Partial<Conversation>): Conversation {
  return { id: 'c1', contactId: 'k1', channelIdentityId: 'i1', channel: 'whatsapp', status: 'bot', state: 'nuevo', materia: null, viabilidad: null, followUp: null, assignedAgentId: null, lastMessageAt: '', createdAt: '', closedAt: null, ...p } as Conversation;
}
function msg(body: string): Message {
  return { id: 'm', conversationId: 'c1', direction: 'inbound', type: 'text', body, mediaUrl: null, externalId: null, status: 'received', senderAgentId: null, createdAt: '' } as Message;
}

describe('stubPolicy', () => {
  it('en nuevo saluda y pasa a calificando', async () => {
    const d = await stubPolicy.decide({ conversation: conv({ state: 'nuevo' }), newMessages: [msg('hola')] });
    expect(d.actions.some((a) => a.kind === 'reply')).toBe(true);
    expect(d.actions).toContainEqual({ kind: 'setState', state: 'calificando' });
  });
  it('detecta materia tránsito y marca viable', async () => {
    const d = await stubPolicy.decide({ conversation: conv({ state: 'calificando' }), newMessages: [msg('tuve un accidente de tránsito')] });
    expect(d.actions).toContainEqual({ kind: 'setMateria', materia: 'transito' });
    expect(d.actions).toContainEqual({ kind: 'setState', state: 'viable' });
  });
  it('rechazo en calificando cierra', async () => {
    const d = await stubPolicy.decide({ conversation: conv({ state: 'calificando' }), newMessages: [msg('no gracias')] });
    expect(d.actions).toContainEqual({ kind: 'setFollowUp', followUp: 'rechazo' });
    expect(d.actions).toContainEqual({ kind: 'close' });
  });
  it('afirmación en viable hace handoff y pasa a agendando', async () => {
    const d = await stubPolicy.decide({ conversation: conv({ state: 'viable' }), newMessages: [msg('sí, quiero una cita')] });
    expect(d.actions).toContainEqual({ kind: 'setState', state: 'agendando' });
    expect(d.actions.some((a) => a.kind === 'handoff')).toBe(true);
  });
});
