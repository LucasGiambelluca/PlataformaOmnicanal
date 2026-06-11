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

/**
 * Insert an inbound message with an EXPLICIT createdAt (JS Date, millisecond precision).
 *
 * When Postgres uses defaultNow() it stores timestamps with microsecond precision. The processor
 * sets lastBotStepAt via a JS Date (millisecond precision, e.g. 423ms) while the original
 * message.createdAt in the DB may be 423456µs. On the next step, Postgres evaluates
 * "msg.createdAt (423456µs) > lastBotStepAt (423000µs)" as TRUE, causing stale messages to
 * re-appear as "new". Passing an explicit JS Date to createdAt avoids sub-millisecond digits in
 * the DB, making the equality exact and the gt() filter correct.
 */
async function insertInbound(convId: string, body: string, createdAt?: Date) {
  const ts = createdAt ?? new Date();
  await db.insert(messages).values({ conversationId: convId, direction: 'inbound', type: 'text', body, status: 'received', createdAt: ts });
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

    // Use explicit JS Date (millisecond precision) for createdAt so Postgres stores no sub-ms
    // digits and the processor's lastBotStepAt comparison works correctly.
    const t1 = new Date();
    await insertInbound(conv!.id, 'quiero un turno', t1);
    await step(conv!.id, policy);

    const t2 = new Date(t1.getTime() + 500); // +500ms, well after t1
    await insertInbound(conv!.id, '1', t2);
    await step(conv!.id, policy);

    const appts = await db.select().from(appointments).where(eq(appointments.contactId, c!.id));
    expect(appts.length).toBe(1);
    const [updated] = await db.select().from(conversations).where(eq(conversations.id, conv!.id));
    expect(updated!.status).toBe('agendada');
  });
});
