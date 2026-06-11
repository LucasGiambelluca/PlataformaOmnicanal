import { sql, db } from './client.js';
import { users, contacts, channelIdentities, conversations, messages, intakeForms, offices, flows, agentAvailability } from './schema.js';
import { hashPassword } from '../core/auth/password.js';
import type { Channel, Materia } from '@pys/shared';
import { eq } from 'drizzle-orm';
import { DEFAULT_FLOW_NODES, DEFAULT_FLOW_EDGES, DEFAULT_FLOW_TRIGGER } from './flows/default-flow.js';

async function main() {
  await sql`TRUNCATE TABLE agent_availability, materia_abogado, handoff_events, messages, intake_forms, appointments, legalsurf_orders, conversations, channel_identities, contacts, users, offices RESTART IDENTITY CASCADE`;

  await db.insert(offices).values([
    { code: 'caba', nombre: 'CABA', direccion: 'Av. Corrientes 1234' },
    { code: 'quilmes', nombre: 'Quilmes', direccion: 'Rivadavia 100' },
    { code: 'haedo', nombre: 'Haedo', direccion: 'Rivadavia 15000' },
    { code: 'videollamada', nombre: 'Videollamada', direccion: null },
  ]);

  const pwd = await hashPassword('prats1234');
  const insertedUsers = await db.insert(users).values([
    { role: 'admin', nombre: 'Admin', email: 'admin@pys.com', passwordHash: pwd },
    { role: 'agente', nombre: 'Daiana', email: 'daiana@pys.com', passwordHash: pwd, office: 'caba', phone: '+5491150000001' },
    { role: 'agente', nombre: 'Serena', email: 'serena@pys.com', passwordHash: pwd, office: 'quilmes', phone: '+5491150000002' },
    { role: 'agente', nombre: 'Maura', email: 'maura@pys.com', passwordHash: pwd, office: 'haedo', phone: '+5491150000003' },
    { role: 'agente', nombre: 'Dani', email: 'dani@pys.com', passwordHash: pwd, office: 'videollamada', phone: '+5491150000004' },
    { role: 'agente', nombre: 'Lourdes', email: 'lourdes@pys.com', passwordHash: pwd, office: 'videollamada', phone: '+5491150000005' },
    { role: 'agente', nombre: 'Lara', email: 'lara@pys.com', passwordHash: pwd, office: 'videollamada', phone: '+5491150000006' },
  ]).returning({ id: users.id, role: users.role });
  const firstAgentId = insertedUsers.find((u) => u.role === 'agente')!.id;

  const agentIds = insertedUsers.filter((u) => u.role === 'agente').map((u) => u.id);
  const availRows = agentIds.flatMap((agentId) =>
    [1, 2, 3, 4, 5].map((weekday) => ({ agentId, weekday, startMin: 540, endMin: 1080 })));
  if (availRows.length) await db.insert(agentAvailability).values(availRows);

  const channels: Channel[] = ['whatsapp', 'instagram', 'messenger', 'tiktok'];
  const materias: Materia[] = ['transito', 'jubilaciones', 'art', 'despidos', 'multas', 'veraz', 'pension', 'general'];
  const nombres = ['María González', 'Jorge López', 'Rosa Pérez', 'Carlos Díaz', 'Ana Ruiz', 'Luis Sosa', 'Eva Molina', 'Juan Vega'];

  for (let i = 0; i < 25; i++) {
    const ch = channels[i % channels.length]!;
    const [c] = await db.insert(contacts).values({
      displayName: `${nombres[i % nombres.length]} ${i}`,
      phone: `+54911${String(50000000 + i)}`,
    }).returning();
    const [ci] = await db.insert(channelIdentities).values({
      contactId: c!.id, channel: ch, externalId: `${ch}-${i}`, handle: `user_${i}`,
    }).returning();
    const stale = i % 5 === 0;
    const lastMsg = stale ? new Date(Date.now() - 80 * 3600 * 1000) : new Date(Date.now() - i * 60000);
    const [conv] = await db.insert(conversations).values({
      contactId: c!.id, channelIdentityId: ci!.id, channel: ch,
      status: stale ? 'en_espera' : (i % 3 === 0 ? 'abierta_humano' : 'bot'),
      state: stale ? 'estancada' : 'calificando',
      materia: materias[i % materias.length], viabilidad: i % 2 === 0 ? 'alta' : 'media',
      lastMessageAt: lastMsg,
    }).returning();
    await db.insert(messages).values([
      { conversationId: conv!.id, direction: 'inbound', type: 'text', body: 'Hola, tengo una consulta', createdAt: new Date(lastMsg.getTime() - 120000) },
      { conversationId: conv!.id, direction: 'outbound_bot', type: 'text', body: '¿Podés contarme más?', createdAt: new Date(lastMsg.getTime() - 60000) },
      { conversationId: conv!.id, direction: 'inbound', type: 'text', body: 'Sí, claro', createdAt: lastMsg },
    ]);
    if (i < 6) {
      await db.insert(intakeForms).values({
        contactId: c!.id, conversationId: conv!.id, materia: materias[i % materias.length]!,
        nombre: c!.displayName, zona: i % 2 ? 'GBA' : 'CABA',
        campos: { fechaHecho: '2026-03-01', lesiones: 'fractura' }, resumen: 'Caso de ejemplo.', completo: i % 2 === 0,
        createdByAgentId: firstAgentId,
      });
    }
  }
  const [existingFlow] = await db.select().from(flows).where(eq(flows.isDefault, true));
  if (!existingFlow) {
    await db.insert(flows).values({
      name: 'Flujo default (paridad stub)', trigger: DEFAULT_FLOW_TRIGGER,
      nodes: DEFAULT_FLOW_NODES, edges: DEFAULT_FLOW_EDGES, isActive: true, isDefault: true,
    });
  }

  console.log('seed OK');
  await sql.end();
}
main();
