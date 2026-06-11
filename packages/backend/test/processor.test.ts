import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/client.js';
import { contacts, channelIdentities, conversations, messages, appointments, users } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { step } from '../src/engine/processor.js';
import type { Policy, PolicyContext } from '../src/engine/policy.js';

afterAll(async () => { await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); });

async function seedConv(state: 'nuevo' | 'calificando' = 'nuevo', inbound = 'hola') {
  const [c] = await db.insert(contacts).values({ displayName: 'María' }).returning();
  const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
  const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp', status: 'bot', state }).returning();
  await db.insert(messages).values({ conversationId: conv!.id, direction: 'inbound', type: 'text', body: inbound, status: 'received' });
  return conv!.id;
}

async function seedBotConversation() {
  const [c] = await db.insert(contacts).values({ displayName: 'Test Contact' }).returning();
  const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-book-1' }).returning();
  const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp', status: 'bot', state: 'nuevo' }).returning();
  await db.insert(messages).values({ conversationId: conv!.id, direction: 'inbound', type: 'text', body: 'quiero una cita', status: 'received' });
  return { convId: conv!.id, contactId: c!.id };
}

describe('processor.step', () => {
  it('en nuevo responde y avanza a calificando', async () => {
    const id = await seedConv('nuevo', 'hola');
    await step(id);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
    expect(conv!.state).toBe('calificando');
    expect(conv!.lastBotStepAt).toBeTruthy();
    const out = await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'));
    expect(out.length).toBeGreaterThan(0);
  });
  it('detecta materia y marca viable', async () => {
    const id = await seedConv('calificando', 'tuve un accidente de tránsito');
    await step(id);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
    expect(conv!.materia).toBe('transito');
    expect(conv!.state).toBe('viable');
  });
  it('no procesa si la conversación está en manos de un humano', async () => {
    const id = await seedConv('calificando', 'hola');
    await db.update(conversations).set({ status: 'abierta_humano' }).where(eq(conversations.id, id));
    await step(id);
    const out = await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'));
    expect(out).toHaveLength(0);
  });
  it('pasa el historial reciente (incluye outbound) a la policy', async () => {
    const id = await seedConv('calificando', 'me chocaron');
    await db.insert(messages).values({ conversationId: id, direction: 'outbound_bot', type: 'text', body: 'contame tu caso', status: 'sent' });
    let captured: PolicyContext | undefined;
    const capturing: Policy = { async decide(ctx) { captured = ctx; return { actions: [] }; } };
    await step(id, capturing);
    expect(captured?.history).toBeDefined();
    expect(captured!.history!.some((m) => m.direction === 'outbound_bot')).toBe(true);
  });
  it('lastBotStepAt = createdAt del último mensaje procesado (no wall-clock)', async () => {
    const id = await seedConv('nuevo', 'hola');
    const [inbound] = await db.select().from(messages).where(eq(messages.conversationId, id));
    await step(id);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
    expect(conv!.lastBotStepAt!.getTime()).toBe(inbound!.createdAt.getTime());
  });
  it('bookSlot inserta appointment y pasa la conversación a agendada', async () => {
    const { convId, contactId } = await seedBotConversation();
    const slotIso = '2026-06-22T13:00:00.000Z';
    const policy = { decide: async () => ({ actions: [
      { kind: 'bookSlot', agentId: null, office: 'caba', scheduledAt: slotIso, durationMin: 30 },
    ] }) };
    await step(convId, policy as never);
    const appts = await db.select().from(appointments).where(eq(appointments.contactId, contactId));
    expect(appts.length).toBe(1);
    expect(appts[0]!.scheduledAt.toISOString()).toBe(slotIso);
    const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
    expect(c!.status).toBe('agendada');
  });
  it('bookSlot NO duplica si el slot del abogado se solapa con una cita existente', async () => {
    const { convId } = await seedBotConversation();
    const [agent] = await db.insert(users).values({ role: 'agente', nombre: 'Ana', email: 'ana.clash@pys.com', passwordHash: 'x' }).returning();
    const [c2] = await db.insert(contacts).values({ displayName: 'Otro' }).returning();
    // cita existente 13:00-14:00 (60 min)
    await db.insert(appointments).values({ contactId: c2!.id, agentId: agent!.id, office: 'caba', scheduledAt: new Date('2026-06-22T13:00:00.000Z'), durationMin: 60, status: 'pendiente' });
    // intento agendar el mismo abogado 13:30 (30 min) → solapa → NO debe insertar
    const policy = { decide: async () => ({ actions: [
      { kind: 'bookSlot', agentId: agent!.id, office: 'caba', scheduledAt: '2026-06-22T13:30:00.000Z', durationMin: 30 },
    ] }) };
    await step(convId, policy as never);
    const appts = await db.select().from(appointments).where(eq(appointments.agentId, agent!.id));
    expect(appts.length).toBe(1); // solo la pre-existente
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, convId));
    expect(conv!.status).not.toBe('agendada');
  });
});
