import { and, asc, eq, gt, ne } from 'drizzle-orm';
import type { Conversation as ConvDTO, Message as MsgDTO } from '@pys/shared';
import { db } from '../db/client.js';
import { conversations, messages, channelIdentities, appointments } from '../db/schema.js';
import { bus } from '../core/events.js';
import { enqueueOutbound } from '../core/queue.js';
import { canTransition } from './machine.js';
import { stubPolicy } from './stub-policy.js';
import type { Policy } from './policy.js';
import { scheduleStale } from './scheduler.js';

/** Cuántos mensajes recientes ve la IA como historial del hilo. */
const HISTORY_LIMIT = 20;

function toDto(c: typeof conversations.$inferSelect): ConvDTO {
  return {
    id: c.id, contactId: c.contactId, channelIdentityId: c.channelIdentityId, connectionId: c.connectionId, channel: c.channel,
    status: c.status, state: c.state, materia: c.materia, viabilidad: c.viabilidad, followUp: c.followUp,
    assignedAgentId: c.assignedAgentId, lastMessageAt: c.lastMessageAt.toISOString(),
    createdAt: c.createdAt.toISOString(), closedAt: c.closedAt?.toISOString() ?? null,
  };
}
function msgDto(m: typeof messages.$inferSelect): MsgDTO {
  return {
    id: m.id, conversationId: m.conversationId, direction: m.direction, type: m.type, body: m.body,
    mediaUrl: m.mediaUrl, externalId: m.externalId, status: m.status, senderAgentId: m.senderAgentId,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function step(convId: string, policy: Policy = stubPolicy): Promise<void> {
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, convId));
  if (!conv || conv.status !== 'bot') return;
  const since = conv.lastBotStepAt ?? new Date(0);
  const newMsgs = await db.select().from(messages)
    .where(and(eq(messages.conversationId, convId), eq(messages.direction, 'inbound'), gt(messages.createdAt, since)))
    .orderBy(asc(messages.createdAt));
  if (newMsgs.length === 0) return;

  const recent = await db.select().from(messages)
    .where(eq(messages.conversationId, convId))
    .orderBy(asc(messages.createdAt));
  const history = recent.slice(-HISTORY_LIMIT).map(msgDto);

  const decision = await policy.decide({ conversation: toDto(conv), newMessages: newMsgs.map(msgDto), history });

  const highWater = newMsgs[newMsgs.length - 1]!.createdAt;
  const patch: Partial<typeof conversations.$inferInsert> = { lastBotStepAt: highWater };
  let didReply = false;

  for (const a of decision.actions) {
    switch (a.kind) {
      case 'reply': {
        const [out] = await db.insert(messages).values({ conversationId: convId, direction: 'outbound_bot', type: 'text', body: a.text, status: 'sent' }).returning();
        const [ci] = await db.select().from(channelIdentities).where(eq(channelIdentities.id, conv.channelIdentityId));
        await enqueueOutbound({ messageId: out!.id, connectionId: conv.connectionId, channel: conv.channel, externalUserId: ci!.externalId, text: a.text });
        bus.publish({ type: 'message:new', conversationId: convId, message: out as never });
        didReply = true;
        break;
      }
      case 'setState': if (canTransition(conv.state, a.state)) patch.state = a.state; break;
      case 'setMateria': patch.materia = a.materia; break;
      case 'setViabilidad': patch.viabilidad = a.viabilidad; break;
      case 'setFollowUp': patch.followUp = a.followUp; break;
      case 'handoff': patch.status = 'abierta_humano'; break;
      case 'bookSlot': {
        if (a.agentId) {
          // Anti doble-booking por SOLAPAMIENTO de intervalo (no igualdad exacta de inicio):
          // dos turnos de distinto inicio pero solapados deben rechazarse.
          const newStart = new Date(a.scheduledAt).getTime();
          const newEnd = newStart + a.durationMin * 60000;
          const existing = await db.select().from(appointments).where(and(
            eq(appointments.agentId, a.agentId),
            ne(appointments.status, 'cancelada'),
          ));
          const overlap = existing.some((e) => {
            const s = e.scheduledAt.getTime();
            return s < newEnd && newStart < s + e.durationMin * 60000;
          });
          if (overlap) break;
        }
        await db.insert(appointments).values({
          conversationId: convId, contactId: conv.contactId, agentId: a.agentId,
          office: a.office, scheduledAt: new Date(a.scheduledAt), durationMin: a.durationMin, status: 'pendiente',
        });
        patch.status = 'agendada';
        if (a.agentId) patch.assignedAgentId = a.agentId;
        break;
      }
      case 'close': patch.status = 'cerrada'; patch.closedAt = new Date(); break;
    }
  }

  await db.update(conversations).set(patch).where(eq(conversations.id, convId));
  if (didReply) await scheduleStale(convId);
  const [updated] = await db.select().from(conversations).where(eq(conversations.id, convId));
  if (updated) bus.publish({ type: 'conversation:updated', conversation: updated as never });
}
