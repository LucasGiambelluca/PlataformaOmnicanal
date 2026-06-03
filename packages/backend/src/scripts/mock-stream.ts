import { db, sql } from '../db/client.js';
import { conversations, messages } from '../db/schema.js';
import { desc, eq } from 'drizzle-orm';

const FRASES = ['Hola, necesito ayuda', '¿Me podés llamar?', 'Tengo los papeles listos', '¿Cuánto sale la consulta?'];

async function tick() {
  const [conv] = await db.select().from(conversations).orderBy(desc(conversations.lastMessageAt)).limit(1);
  if (!conv) return;
  const body = FRASES[Math.floor(Date.now() / 1000) % FRASES.length]!;
  await db.insert(messages).values({ conversationId: conv.id, direction: 'inbound', type: 'text', body });
  await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conv.id));
  await fetch(`http://localhost:${process.env.PORT ?? 3000}/internal/notify`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ conversationId: conv.id }),
  }).catch(() => {});
  console.log('mock msg →', conv.id, body);
}
setInterval(() => { void tick(); }, 5000);
console.log('mock-stream corriendo (Ctrl-C para parar)');
