import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { getCreds, getActiveCreds, saveConnection, listStatus, removeConnection, recordTest } from '../src/channels/connections.js';
import { db } from '../src/db/client.js';
import { channelConnections } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { resetDb, closeDb } from './helpers/db.js';
import type { WhatsappCreds } from '@pys/shared';

const wa: WhatsappCreds = { phoneNumberId: '123', accessToken: 'tok', verifyToken: 'vt', appSecret: 'as' };

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await closeDb(); });

describe('connections service', () => {
  it('saveConnection cifra (no guarda texto plano) y getCreds descifra', async () => {
    await saveConnection('whatsapp', wa, true);
    const [row] = await db.select().from(channelConnections).where(eq(channelConnections.channel, 'whatsapp'));
    expect(row!.credentialsEnc).not.toContain('tok');
    expect(await getCreds('whatsapp')).toEqual(wa);
  });
  it('upsert: una sola fila por canal', async () => {
    await saveConnection('whatsapp', wa, false);
    await saveConnection('whatsapp', { ...wa, accessToken: 'tok2' }, true);
    const rows = await db.select().from(channelConnections).where(eq(channelConnections.channel, 'whatsapp'));
    expect(rows.length).toBe(1);
    expect((await getCreds('whatsapp') as WhatsappCreds).accessToken).toBe('tok2');
  });
  it('getActiveCreds null si inactiva', async () => {
    await saveConnection('whatsapp', wa, false);
    expect(await getActiveCreds('whatsapp')).toBe(null);
    await saveConnection('whatsapp', wa, true);
    expect(await getActiveCreds('whatsapp')).toEqual(wa);
  });
  it('listStatus enmascara (sin secretos) y cubre los 4 canales', async () => {
    await saveConnection('whatsapp', wa, true);
    const st = await listStatus();
    expect(st.length).toBe(4);
    const waSt = st.find((s) => s.channel === 'whatsapp')!;
    expect(waSt.configured).toBe(true);
    // verifica que no se filtren secretos (accessToken, appSecret, etc.)
    expect(JSON.stringify(st)).not.toContain('accessToken');
    expect(JSON.stringify(st)).not.toContain('appSecret');
  });
  it('recordTest persiste resultado; removeConnection borra', async () => {
    await saveConnection('whatsapp', wa, true);
    await recordTest('whatsapp', false, 'boom');
    expect((await listStatus()).find((s) => s.channel === 'whatsapp')!.lastTestError).toBe('boom');
    await removeConnection('whatsapp');
    expect(await getCreds('whatsapp')).toBe(null);
  });
});
