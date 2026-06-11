import { and, eq, gte, ne } from 'drizzle-orm';
import { db } from '../db/client.js';
import { users, agentAvailability, materiaAbogado, appointments } from '../db/schema.js';
import { findSlots, type FindSlotsInput, type Slot, type SchedulingData } from './slots.js';
import type { Office, Materia } from '@pys/shared';

export async function loadSchedulingData(now: Date = new Date()): Promise<SchedulingData> {
  const agentRows = await db.select().from(users).where(and(eq(users.role, 'agente'), eq(users.active, true)));
  const avail = await db.select().from(agentAvailability);
  const map = await db.select().from(materiaAbogado);
  const taken = await db.select().from(appointments)
    .where(and(gte(appointments.scheduledAt, now), ne(appointments.status, 'cancelada')));
  return {
    agents: agentRows.map((a) => ({ id: a.id, nombre: a.nombre, office: (a.office ?? 'caba') as Office, slotDurationMin: a.slotDurationMin })),
    availability: avail.map((v) => ({ agentId: v.agentId, weekday: v.weekday, startMin: v.startMin, endMin: v.endMin })),
    materiaMap: map.map((m) => ({ materia: m.materia as Materia, agentId: m.agentId })),
    takenAppointments: taken.map((t) => ({ agentId: t.agentId, scheduledAt: t.scheduledAt.toISOString(), durationMin: t.durationMin })),
  };
}

/** SchedulingPort de producción: carga datos y delega al motor puro. */
export class DrizzleSchedulingPort {
  async findSlots(input: FindSlotsInput): Promise<Slot[]> {
    const now = new Date();
    const data = await loadSchedulingData(now);
    return findSlots(input, data, now);
  }
}
