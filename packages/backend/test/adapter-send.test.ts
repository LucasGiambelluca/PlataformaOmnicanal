import { describe, it, expect, vi, afterEach } from 'vitest';
import { whatsappAdapter } from '../src/channels/whatsapp.js';
import { makeMetaAdapter } from '../src/channels/meta-messaging.js';
import type { WhatsappCreds, MetaCreds } from '@pys/shared';

afterEach(() => vi.restoreAllMocks());
const msg = { channel: 'whatsapp' as const, externalUserId: 'u1', text: 'hola' };
const wa: WhatsappCreds = { phoneNumberId: 'PN1', accessToken: 'TOK', verifyToken: 'vt', appSecret: 'as' };

describe('adapter send con creds inyectadas', () => {
  it('sin creds → SIM (no llama fetch, providerMessageId sim-*)', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const r = await whatsappAdapter.send(msg);
    expect(spy).not.toHaveBeenCalled();
    expect(r.ok).toBe(true);
    expect(r.providerMessageId).toMatch(/^sim-/);
  });
  it('con creds → fetch real usando phoneNumberId+token', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"messages":[{"id":"wamid.X"}]}', { status: 200 }));
    const r = await whatsappAdapter.send(msg, wa);
    expect(String(spy.mock.calls[0]![0])).toContain('PN1');
    expect(spy.mock.calls[0]![1]!.headers).toMatchObject({ authorization: 'Bearer TOK' });
    expect(r).toMatchObject({ ok: true, providerMessageId: 'wamid.X' });
  });
  it('meta con creds usa pageAccessToken', async () => {
    const meta: MetaCreds = { pageAccessToken: 'PGT', pageId: 'p', verifyToken: 'vt', appSecret: 'as' };
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"message_id":"m1"}', { status: 200 }));
    const r = await makeMetaAdapter('messenger').send({ channel: 'messenger', externalUserId: 'u', text: 'h' }, meta);
    expect(String(spy.mock.calls[0]![0])).toContain('PGT');
    expect(r).toMatchObject({ ok: true, providerMessageId: 'm1' });
  });
});
