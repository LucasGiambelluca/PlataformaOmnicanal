import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/client.js';
import { users, contacts, channelIdentities, conversations, flows, agentAvailability, appointments, messages } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { step } from '../src/engine/processor.js';
import { createFlowPolicy } from '../src/engine/flow/flow-policy.js';
import { DrizzleFlowDataSource } from '../src/engine/flow/drizzle-data-source.js';
import { DrizzleSchedulingPort } from '../src/scheduling/drizzle-scheduling.js';
import { registerExecutors } from '../src/engine/flow/bootstrap.js';

registerExecutors();

// createdAt natural (defaultNow, precisión µs). Esto reproduce el escenario real donde el
// mensaje del turno previo puede re-aparecer concatenado; el executor agendarCita parsea el
// último número del input, así el flujo igual agenda. Si esto pasa, el parsing es robusto.
async function insertInbound(convId: string, body: string) {
  await db.insert(messages).values({ conversationId: convId, direction: 'inbound', type: 'text', body, status: 'received' });
}

describe('e2e agendar cita', () => {
  afterAll(async () => { await redis.quit(); });
  beforeEach(async () => { await resetDb(); });

  it('un flujo con agendarCita crea la cita y agenda la conversación', async () => {
    const policy = createFlowPolicy(new DrizzleFlowDataSource(), undefined, undefined, new DrizzleSchedulingPort());

    const [agent] = await db.insert(users).values({ role: 'agente', nombre: 'Ana', email: 'ana@pys.com', passwordHash: 'x', office: 'caba', slotDurationMin: 60 }).returning();
    await db.insert(agentAvailability).values([0,1,2,3,4,5,6].map((weekday) => ({ agentId: agent!.id, weekday, startMin: 0, endMin: 1439 })));
    const [c] = await db.insert(contacts).values({ displayName: 'Lead' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
    const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp', status: 'bot', state: 'calificando', materia: 'transito' }).returning();
    await db.insert(flows).values({
      name: 'Flujo agenda', trigger: { channel: 'whatsapp' }, isActive: true, isDefault: true,
      nodes: [
        { id: 's', type: 'start', data: {}, position: { x: 0, y: 0 } },
        { id: 'ag', type: 'agendarCita', data: { daysAhead: 14, slotsToOffer: 5 }, position: { x: 0, y: 100 } },
      ],
      edges: [{ id: 'e1', source: 's', target: 'ag' }],
    });

    await insertInbound(conv!.id, 'quiero un turno');
    await step(conv!.id, policy);   // ofrece turnos, espera

    await insertInbound(conv!.id, '1');
    await step(conv!.id, policy);   // el lead elige "1" → agenda

    const appts = await db.select().from(appointments).where(eq(appointments.contactId, c!.id));
    expect(appts.length).toBe(1);
    const [updated] = await db.select().from(conversations).where(eq(conversations.id, conv!.id));
    expect(updated!.status).toBe('agendada');
  });
});
