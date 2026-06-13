import { eq } from 'drizzle-orm';
import type { Channel, Provider, ChannelCreds, WhatsappCreds, MetaCreds, TiktokCreds, ConnectionStatus } from '@pys/shared';
import { db } from '../db/client.js';
import { channelConnections } from '../db/schema.js';
import { encryptJson, decryptJson } from '../core/crypto.js';

type Row = typeof channelConnections.$inferSelect;

export function deriveIdentityKey(channel: Channel, provider: Provider, creds: ChannelCreds): string {
  if (channel === 'whatsapp' && provider === 'cloud_api') return (creds as WhatsappCreds).phoneNumberId;
  if ((channel === 'instagram' || channel === 'messenger') && provider === 'meta') return (creds as MetaCreds).pageId;
  if (channel === 'tiktok' && provider === 'tiktok') return (creds as TiktokCreds).appKey;
  throw new Error(`No se puede derivar identityKey para ${channel}/${provider} (combinación inválida o Evolution → B2)`);
}

function toStatus(r: Row): ConnectionStatus {
  return {
    id: r.id, channel: r.channel, provider: r.provider, label: r.label, identityKey: r.identityKey,
    isActive: r.isActive, flowId: r.flowId,
    lastTestAt: r.lastTestAt?.toISOString() ?? null, lastTestOk: r.lastTestOk ?? null, lastTestError: r.lastTestError ?? null,
  };
}

export async function listConnections(): Promise<ConnectionStatus[]> {
  return (await db.select().from(channelConnections)).map(toStatus);
}

export async function getConnectionById(id: string): Promise<Row | undefined> {
  return (await db.select().from(channelConnections).where(eq(channelConnections.id, id)))[0];
}

export async function getConnectionByIdentityKey(key: string): Promise<Row | undefined> {
  return (await db.select().from(channelConnections).where(eq(channelConnections.identityKey, key)))[0];
}

export async function getCredsByConnection(id: string): Promise<ChannelCreds | null> {
  const r = await getConnectionById(id);
  if (!r) return null;
  try { return decryptJson(r.credentialsEnc) as ChannelCreds; } catch { return null; }
}

export async function findByVerifyToken(channel: Channel, token: string): Promise<Row | undefined> {
  const rows = await db.select().from(channelConnections).where(eq(channelConnections.channel, channel));
  for (const r of rows) {
    try { if ((decryptJson(r.credentialsEnc) as { verifyToken?: string }).verifyToken === token) return r; }
    catch (err) { console.warn(`findByVerifyToken: no se pudo descifrar la conexión ${r.id}`, err); }
  }
  return undefined;
}

export async function createConnection(input: { channel: Channel; provider: Provider; label: string; creds: ChannelCreds; isActive: boolean; flowId: string | null }): Promise<Row> {
  const identityKey = deriveIdentityKey(input.channel, input.provider, input.creds);
  const credentialsEnc = encryptJson(input.creds);
  const [row] = await db.insert(channelConnections).values({
    channel: input.channel, provider: input.provider, label: input.label,
    identityKey, credentialsEnc, isActive: input.isActive, flowId: input.flowId,
  }).returning();
  if (!row) throw new Error('createConnection: el insert no devolvió fila');
  return row;
}

export async function updateConnection(id: string, patch: { label?: string; isActive?: boolean; flowId?: string | null; creds?: ChannelCreds }): Promise<Row | undefined> {
  const existing = await getConnectionById(id);
  if (!existing) return undefined;
  const set: Partial<typeof channelConnections.$inferInsert> = { updatedAt: new Date() };
  if (patch.label !== undefined) set.label = patch.label;
  if (patch.isActive !== undefined) set.isActive = patch.isActive;
  if (patch.flowId !== undefined) set.flowId = patch.flowId;
  if (patch.creds !== undefined) {
    set.credentialsEnc = encryptJson(patch.creds);
    set.identityKey = deriveIdentityKey(existing.channel, existing.provider, patch.creds);
  }
  const [row] = await db.update(channelConnections).set(set).where(eq(channelConnections.id, id)).returning();
  return row;
}

export async function recordTest(id: string, ok: boolean, error: string | null): Promise<void> {
  await db.update(channelConnections).set({ lastTestAt: new Date(), lastTestOk: ok, lastTestError: error }).where(eq(channelConnections.id, id));
}

export async function removeConnection(id: string): Promise<void> {
  await db.delete(channelConnections).where(eq(channelConnections.id, id));
}
