import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { agendarCitaExec } from '../src/engine/flow/executors/agendar-cita.js';
import type { ExecutorContext, SchedulingPort } from '../src/engine/flow/types.js';
import type { Slot } from '../src/scheduling/slots.js';

const conv = { id: 'c1', materia: 'transito', state: 'calificando' } as unknown as Conversation;
function node(data: Record<string, unknown> = { daysAhead: 14, slotsToOffer: 5 }): FlowNode {
  return { id: 'n', type: 'agendarCita' as FlowNode['type'], data, position: { x: 0, y: 0 } };
}
const SLOTS: Slot[] = [
  { agentId: 'a1', agentNombre: 'Ana', office: 'caba', scheduledAt: '2026-06-22T13:00:00.000Z', durationMin: 30 },
  { agentId: 'a2', agentNombre: 'Beto', office: 'quilmes', scheduledAt: '2026-06-22T14:00:00.000Z', durationMin: 60 },
];
function ctx(over: Partial<ExecutorContext>): ExecutorContext {
  return { context: {}, input: '', conversation: conv, resuming: false,
    scheduling: { findSlots: async () => SLOTS } as SchedulingPort, ...over };
}

describe('agendarCitaExec', () => {
  it('1ª visita con slots → reply numerado + offeredSlots + waitForInput', async () => {
    const r = await agendarCitaExec.run(node(), ctx({}));
    expect(r.waitForInput).toBe(true);
    expect(r.context!.offeredSlots).toEqual(SLOTS);
    expect((r.actions![0] as { kind: string; text: string }).text).toMatch(/1[).]/);
  });

  it('sin slots → reply + handoff + end', async () => {
    const r = await agendarCitaExec.run(node(), ctx({ scheduling: { findSlots: async () => [] } as SchedulingPort }));
    expect(r.end).toBe(true);
    expect(r.actions!.some((a) => a.kind === 'handoff')).toBe(true);
  });

  it('resume válido ("2") → Action bookSlot con el slot elegido + reply', async () => {
    const r = await agendarCitaExec.run(node(), ctx({ resuming: true, input: '2', context: { offeredSlots: SLOTS } }));
    const book = r.actions!.find((a) => a.kind === 'bookSlot') as { kind: string; agentId: string; scheduledAt: string; durationMin: number };
    expect(book.agentId).toBe('a2');
    expect(book.scheduledAt).toBe('2026-06-22T14:00:00.000Z');
    expect(book.durationMin).toBe(60); // toma la duración real del slot, no un fijo
    expect(r.waitForInput).toBeFalsy();
  });

  it('resume con input concatenado ("quiero un turno 2") → bookSlot del slot 2', async () => {
    // El processor puede concatenar un mensaje previo re-procesado; el executor toma el último número.
    const r = await agendarCitaExec.run(node(), ctx({ resuming: true, input: 'quiero un turno 2', context: { offeredSlots: SLOTS } }));
    const book = r.actions!.find((a) => a.kind === 'bookSlot') as { kind: string; agentId: string; scheduledAt: string };
    expect(book.agentId).toBe('a2');
    expect(book.scheduledAt).toBe('2026-06-22T14:00:00.000Z');
  });

  it('resume inválido → re-pregunta y conserva la oferta', async () => {
    const r = await agendarCitaExec.run(node(), ctx({ resuming: true, input: 'mañana', context: { offeredSlots: SLOTS } }));
    expect(r.waitForInput).toBe(true);
    expect(r.actions!.every((a) => a.kind === 'reply')).toBe(true);
  });
});
