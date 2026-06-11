import { describe, it, expect } from 'vitest';
import { findSlots, type SchedulingData } from '../src/scheduling/slots.js';

const NOW = new Date('2026-06-15T15:00:00.000Z'); // 12:00 ART (UTC-3)

function baseData(over: Partial<SchedulingData> = {}): SchedulingData {
  return {
    agents: [{ id: 'a1', nombre: 'Ana', office: 'caba', slotDurationMin: 60 }],
    availability: [{ agentId: 'a1', weekday: 1, startMin: 540, endMin: 720 }], // Lun 09:00-12:00
    materiaMap: [],
    takenAppointments: [],
    ...over,
  };
}

describe('findSlots', () => {
  it('genera slots de la franja menos el pasado (mismo día)', () => {
    const slots = findSlots({ materia: null, daysAhead: 8, limit: 10 }, baseData(), NOW);
    const lun22 = slots.filter((s) => s.scheduledAt.startsWith('2026-06-22'));
    expect(lun22.length).toBe(3); // 09,10,11 ART
    expect(slots.every((s) => new Date(s.scheduledAt) > NOW)).toBe(true);
  });

  it('respeta slotDurationMin', () => {
    const slots = findSlots({ materia: null, daysAhead: 8, limit: 10 },
      baseData({ agents: [{ id: 'a1', nombre: 'Ana', office: 'caba', slotDurationMin: 30 }] }), NOW);
    const lun22 = slots.filter((s) => s.scheduledAt.startsWith('2026-06-22'));
    expect(lun22.length).toBe(6);
  });

  it('descarta slots ocupados (solape)', () => {
    const taken = [{ agentId: 'a1', scheduledAt: '2026-06-22T13:00:00.000Z', durationMin: 60 }]; // 10:00 ART
    const slots = findSlots({ materia: null, daysAhead: 8, limit: 10 }, baseData({ takenAppointments: taken }), NOW);
    const lun22 = slots.filter((s) => s.scheduledAt.startsWith('2026-06-22'));
    expect(lun22.length).toBe(2);
  });

  it('filtra abogados por materia (mapeo); sin mapeo = todos', () => {
    const data = baseData({
      agents: [
        { id: 'a1', nombre: 'Ana', office: 'caba', slotDurationMin: 60 },
        { id: 'a2', nombre: 'Beto', office: 'quilmes', slotDurationMin: 60 },
      ],
      availability: [
        { agentId: 'a1', weekday: 1, startMin: 540, endMin: 600 },
        { agentId: 'a2', weekday: 1, startMin: 540, endMin: 600 },
      ],
      materiaMap: [{ materia: 'transito', agentId: 'a2' }],
    });
    const conMateria = findSlots({ materia: 'transito', daysAhead: 8, limit: 10 }, data, NOW);
    expect(conMateria.every((s) => s.agentId === 'a2')).toBe(true);
    const sinMapeo = findSlots({ materia: 'jubilaciones', daysAhead: 8, limit: 10 }, data, NOW);
    expect(new Set(sinMapeo.map((s) => s.agentId))).toEqual(new Set(['a1', 'a2']));
  });

  it('ordena por fecha y limita', () => {
    const slots = findSlots({ materia: null, daysAhead: 30, limit: 2 }, baseData(), NOW);
    expect(slots.length).toBe(2);
    expect(new Date(slots[0]!.scheduledAt) <= new Date(slots[1]!.scheduledAt)).toBe(true);
  });
});
