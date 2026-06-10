import { describe, it, expect, vi, afterEach } from 'vitest';
import { testConnection } from '../src/channels/test-connection.js';
import type { WhatsappCreds, MetaCreds, TiktokCreds } from '@pys/shared';

afterEach(() => vi.restoreAllMocks());

const wa: WhatsappCreds = { phoneNumberId: '123', accessToken: 'tok', verifyToken: 'vt', appSecret: 'as' };
const meta: MetaCreds = { pageAccessToken: 'pt', pageId: 'pid', verifyToken: 'vt', appSecret: 'as' };
const tt: TiktokCreds = { appKey: 'k', appSecret: 's', accessToken: 'a' };

describe('testConnection', () => {
  it('whatsapp ok si la API responde 200', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    expect(await testConnection('whatsapp', wa)).toEqual({ ok: true });
  });
  it('whatsapp falla si la API responde !ok', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"error":"bad"}', { status: 401 }));
    const r = await testConnection('whatsapp', wa);
    expect(r.ok).toBe(false);
  });
  it('meta usa pageId', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await testConnection('messenger', meta);
    expect(String(spy.mock.calls[0]![0])).toContain('pid');
  });
  it('tiktok soft-ok sin llamar API', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    expect(await testConnection('tiktok', tt)).toEqual({ ok: true });
    expect(spy).not.toHaveBeenCalled();
  });
  it('no filtra la credencial en el error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network tok-leak'));
    const r = await testConnection('whatsapp', wa);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain('tok');
  });
});
