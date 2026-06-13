import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { db } from '../src/db/client.js';
import { flows, conversations, contacts, channelIdentities } from '../src/db/schema.js';
import { DrizzleFlowDataSource } from '../src/engine/flow/drizzle-data-source.js';
import { resetDb, closeDb } from './helpers/db.js';

async function seedConv(): Promise<string> {
  const [ct] = await db.insert(contacts).values({ displayName: 'Test' }).returning();
  const [ci] = await db.insert(channelIdentities).values({ contactId: ct!.id, channel: 'whatsapp', externalId: 'x1' }).returning();
  const [c] = await db.insert(conversations).values({ contactId: ct!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();
  return c!.id;
}

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await closeDb(); });

describe('DrizzleFlowDataSource', () => {
  it('findActiveFlow por canal, fallback global a isDefault, y persiste/relee ejecucion', async () => {
    const [f] = await db.insert(flows).values({
      name: 'f', trigger: { channel: 'whatsapp', type: 'channel' }, isActive: true, isDefault: true,
      nodes: [], edges: [],
    }).returning();
    const ds = new DrizzleFlowDataSource();
    expect((await ds.findActiveFlow(null, 'whatsapp', null))?.id).toBe(f!.id);
    // default es fallback global (canal sin flujo propio cae acá)
    expect((await ds.findActiveFlow(null, 'instagram', null))?.id).toBe(f!.id);

    const convId = await seedConv();
    const e1 = await ds.getOrCreateExecution(convId, f!.id);
    e1.currentNodeId = 'n9'; e1.context = { a: 1 };
    await ds.saveExecution(convId, e1);
    const e2 = await ds.getOrCreateExecution(convId, f!.id);
    expect(e2.currentNodeId).toBe('n9');
    expect(e2.context).toEqual({ a: 1 });
  });

  it('sin flujos devuelve null', async () => {
    const ds = new DrizzleFlowDataSource();
    expect(await ds.findActiveFlow(null, 'whatsapp', null)).toBe(null);
  });
});
