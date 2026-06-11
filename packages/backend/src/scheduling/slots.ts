import { DateTime } from 'luxon';
import type { Materia, Office } from '@pys/shared';

const TZ = 'America/Argentina/Buenos_Aires';

export interface Slot { agentId: string; agentNombre: string; office: Office; scheduledAt: string /* ISO UTC */; durationMin: number }
export interface FindSlotsInput { materia: Materia | null; daysAhead?: number; limit?: number }

export interface SchedulingAgent { id: string; nombre: string; office: Office; slotDurationMin: number }
export interface SchedulingData {
  agents: SchedulingAgent[];
  availability: { agentId: string; weekday: number; startMin: number; endMin: number }[];
  materiaMap: { materia: Materia; agentId: string }[];
  takenAppointments: { agentId: string | null; scheduledAt: string; durationMin: number }[];
}

/** Slots libres ordenados por fecha. Función pura: `now` se inyecta para tests. */
export function findSlots(input: FindSlotsInput, data: SchedulingData, now: Date = new Date()): Slot[] {
  const daysAhead = input.daysAhead ?? 14;
  const limit = input.limit ?? 5;

  const mapped = data.materiaMap.filter((m) => m.materia === input.materia).map((m) => m.agentId);
  const eligible = input.materia && mapped.length
    ? data.agents.filter((a) => mapped.includes(a.id))
    : data.agents;

  const nowDt = DateTime.fromJSDate(now, { zone: TZ });
  const taken = data.takenAppointments.map((t) => ({
    agentId: t.agentId, start: DateTime.fromISO(t.scheduledAt), end: DateTime.fromISO(t.scheduledAt).plus({ minutes: t.durationMin }),
  }));

  const out: Slot[] = [];
  for (const agent of eligible) {
    const avail = data.availability.filter((v) => v.agentId === agent.id);
    for (let d = 0; d < daysAhead; d++) {
      const day = nowDt.startOf('day').plus({ days: d });
      const weekday = day.weekday % 7; // luxon: 1=Lun..7=Dom → 0=Dom..6=Sáb
      for (const v of avail.filter((x) => x.weekday === weekday)) {
        for (let m = v.startMin; m + agent.slotDurationMin <= v.endMin; m += agent.slotDurationMin) {
          const start = day.plus({ minutes: m });
          if (start <= nowDt) continue;
          const end = start.plus({ minutes: agent.slotDurationMin });
          const overlap = taken.some((t) => t.agentId === agent.id && t.start < end && start < t.end);
          if (overlap) continue;
          out.push({ agentId: agent.id, agentNombre: agent.nombre, office: agent.office, scheduledAt: start.toUTC().toISO()!, durationMin: agent.slotDurationMin });
        }
      }
    }
  }
  out.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  return out.slice(0, limit);
}
