import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import {
  createConnection, updateConnection, listConnections, removeConnection, recordTest,
  getConnectionById, getCredsByConnection, getConnectionByIdentityKey, deriveIdentityKey, findByVerifyToken,
} from '../src/channels/connections.js';
import { resetDb, closeDb } from './helpers/db.js';
import type { WhatsappCreds } from '@pys/shared';

const wa = (over: Partial<WhatsappCreds> = {}): WhatsappCreds => ({ phoneNumberId: '111', accessToken: 'SECRET_XYZ_9999', verifyToken: 'vt', appSecret: 'as', ...over });

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await closeDb(); });

describe('connections service (multi-conexión)', () => {
  it('createConnection deriva identityKey, cifra y lista sin secretos', async () => {
    const c = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'Previsionales', creds: wa(), isActive: true, flowId: null });
    expect(c.identityKey).toBe('111');
    expect(c.credentialsEnc).not.toContain('SECRET_XYZ_9999');
    const list = await listConnections();
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain('SECRET_XYZ_9999');
    expect(list[0]!.label).toBe('Previsionales');
  });

  it('N conexiones del mismo canal con distinto identityKey', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ phoneNumberId: '111' }), isActive: true, flowId: null });
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'B', creds: wa({ phoneNumberId: '222' }), isActive: true, flowId: null });
    expect(await listConnections()).toHaveLength(2);
  });

  it('identityKey duplicado falla (unique)', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ phoneNumberId: '111' }), isActive: true, flowId: null });
    await expect(createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'B', creds: wa({ phoneNumberId: '111' }), isActive: true, flowId: null })).rejects.toThrow();
  });

  it('getConnectionByIdentityKey + getCredsByConnection', async () => {
    const c = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ phoneNumberId: '111', accessToken: 'tok' }), isActive: true, flowId: null });
    const byKey = await getConnectionByIdentityKey('111');
    expect(byKey!.id).toBe(c.id);
    expect((await getCredsByConnection(c.id) as WhatsappCreds).accessToken).toBe('tok');
  });

  it('updateConnection re-deriva identityKey al cambiar creds y persiste flowId', async () => {
    const c = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ phoneNumberId: '111' }), isActive: false, flowId: null });
    await updateConnection(c.id, { creds: wa({ phoneNumberId: '999' }), isActive: true });
    expect((await getConnectionById(c.id))!.identityKey).toBe('999');
    await updateConnection(c.id, { flowId: null, label: 'A2' });
    expect((await getConnectionById(c.id))!.label).toBe('A2');
  });

  it('findByVerifyToken matchea por token descifrado del canal', async () => {
    await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa({ verifyToken: 'mi-token' }), isActive: true, flowId: null });
    expect((await findByVerifyToken('whatsapp', 'mi-token'))).toBeTruthy();
    expect((await findByVerifyToken('whatsapp', 'otro'))).toBeUndefined();
  });

  it('recordTest persiste y removeConnection borra', async () => {
    const c = await createConnection({ channel: 'whatsapp', provider: 'cloud_api', label: 'A', creds: wa(), isActive: true, flowId: null });
    await recordTest(c.id, false, 'boom');
    expect((await listConnections())[0]!.lastTestError).toBe('boom');
    await removeConnection(c.id);
    expect(await listConnections()).toHaveLength(0);
  });

  it('deriveIdentityKey por canal/provider', () => {
    expect(deriveIdentityKey('whatsapp', 'cloud_api', wa({ phoneNumberId: 'p' }))).toBe('p');
    expect(deriveIdentityKey('messenger', 'meta', { pageAccessToken: 't', pageId: 'PG', verifyToken: 'v', appSecret: 's' })).toBe('PG');
    expect(() => deriveIdentityKey('whatsapp', 'evolution', wa())).toThrow();
    expect(() => deriveIdentityKey('instagram', 'cloud_api', { pageAccessToken: 't', pageId: 'PG', verifyToken: 'v', appSecret: 's' })).toThrow();
  });
});
