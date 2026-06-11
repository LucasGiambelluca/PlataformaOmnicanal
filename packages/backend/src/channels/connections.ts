import { eq } from 'drizzle-orm';
import { CHANNELS, type Channel, type ChannelCreds, type ConnectionStatus } from '@pys/shared';
import { db } from '../db/client.js';
import { channelConnections } from '../db/schema.js';
import { encryptJson, decryptJson } from '../core/crypto.js';

async function row(channel: Channel) {
  return (await db.select().from(channelConnections).where(eq(channelConnections.channel, channel)))[0];
}

export async function getCreds(channel: Channel): Promise<ChannelCreds | null> {
  const r = await row(channel);
  if (!r) return null;
  try { return decryptJson(r.credentialsEnc) as ChannelCreds; }
  catch { return null; }
}

export async function getActiveCreds(channel: Channel): Promise<ChannelCreds | null> {
  const r = await row(channel);
  if (!r || !r.isActive) return null;
  try { return decryptJson(r.credentialsEnc) as ChannelCreds; }
  catch { return null; }
}

export async function saveConnection(channel: Channel, creds: ChannelCreds, isActive: boolean): Promise<void> {
  const credentialsEnc = encryptJson(creds);
  await db.insert(channelConnections).values({ channel, credentialsEnc, isActive })
    .onConflictDoUpdate({ target: channelConnections.channel, set: { credentialsEnc, isActive, updatedAt: new Date() } });
}

export async function recordTest(channel: Channel, ok: boolean, error: string | null): Promise<void> {
  await db.update(channelConnections).set({ lastTestAt: new Date(), lastTestOk: ok, lastTestError: error })
    .where(eq(channelConnections.channel, channel));
}

export async function removeConnection(channel: Channel): Promise<void> {
  await db.delete(channelConnections).where(eq(channelConnections.channel, channel));
}

export async function listStatus(): Promise<ConnectionStatus[]> {
  const rows = await db.select().from(channelConnections);
  const byChannel = new Map(rows.map((r) => [r.channel, r]));
  return CHANNELS.map((channel) => {
    const r = byChannel.get(channel);
    return {
      channel,
      configured: !!r,
      isActive: r?.isActive ?? false,
      lastTestAt: r?.lastTestAt?.toISOString() ?? null,
      lastTestOk: r?.lastTestOk ?? null,
      lastTestError: r?.lastTestError ?? null,
    };
  });
}
