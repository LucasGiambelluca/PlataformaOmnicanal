import { describe, it, expect } from 'vitest';
import fixture from './fixtures/whatsapp.json';
import { whatsappAdapter } from '../src/channels/whatsapp.js';

describe('whatsappAdapter', () => {
  it('parsea un mensaje de texto', () => {
    const out = whatsappAdapter.parseWebhook({ body: fixture, headers: {} });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      channel: 'whatsapp', externalUserId: '5491150000001', handle: 'María González',
      providerMessageId: 'wamid.HBgABC123', type: 'text', text: 'Tuve un accidente de tránsito',
    });
  });
  it('verify devuelve el challenge con token correcto', () => {
    const r = whatsappAdapter.verify({ 'hub.mode': 'subscribe', 'hub.verify_token': 'dev-verify-token', 'hub.challenge': '12345' });
    expect(r).toEqual({ ok: true, challenge: '12345' });
  });
  it('verify rechaza token incorrecto', () => {
    expect(whatsappAdapter.verify({ 'hub.mode': 'subscribe', 'hub.verify_token': 'malo', 'hub.challenge': '1' }).ok).toBe(false);
  });
});
