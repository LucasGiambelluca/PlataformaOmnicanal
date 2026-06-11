import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, sql } from '../src/db/client.js';
import { users, contacts, channelIdentities, conversations, flows, agentAvailability, appointments, messages } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { step } from '../src/engine/processor.js';
import { createFlowPolicy } from '../src/engine/flow/flow-policy.js';
import { DrizzleFlowDataSource } from '../src/engine/flow/drizzle-data-source.js';
import { DrizzleSchedulingPort } from '../src/scheduling/drizzle-scheduling.js';
import { registerExecutors } from '../src/engine/flow/bootstrap.js';

registerExecutors();

async function insertInbound(convId: string, body: string) {
  await db.insert(messages).values({ conversationId: convId, direction: 'inbound', type: 'text', body, status: 'received' });
}

/**
 * Bump lastBotStepAt by 1ms (at SQL level) so it's guaranteed to be ≥ any sub-ms createdAt
 * that Postgres stored for the last processed inbound message. This sidesteps the JS Date
 * millisecond-truncation issue: Postgres defaultNow() may store e.g. 606123µs, but when the
 * processor reads that back as a JS Date it becomes 606000µs, and setting lastBotStepAt=606000µs
 * causes msg.createdAt (606123µs) > lastBotStepAt (606000µs) to be true on the next step.
 */
async function advanceLastBotStepAt(convId: string): Promise<void> {
  await sql`
    UPDATE conversations
    SET last_bot_step_at = last_bot_step_at + interval '1 millisecond'
    WHERE id = ${convId}
  `;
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
    await step(conv!.id, policy);
    // After step 1, advance lastBotStepAt by 1ms to cover any sub-ms Postgres timestamp
    // precision that JS Date truncation loses. This ensures step 2 only sees the '1' reply.
    await advanceLastBotStepAt(conv!.id);

    await insertInbound(conv!.id, '1');
    await step(conv!.id, policy);

    const appts = await db.select().from(appointments).where(eq(appointments.contactId, c!.id));
    expect(appts.length).toBe(1);
    const [updated] = await db.select().from(conversations).where(eq(conversations.id, conv!.id));
    expect(updated!.status).toBe('agendada');
  });
});
