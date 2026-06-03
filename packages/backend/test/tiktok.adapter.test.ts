import { describe, it, expect } from 'vitest';
import fixture from './fixtures/tiktok.json';
import { tiktokAdapter } from '../src/channels/tiktok.js';
import { getAdapter } from '../src/channels/registry.js';

describe('tiktokAdapter', () => {
  it('parsea un mensaje', () => {
    const out = tiktokAdapter.parseWebhook({ body: fixture, headers: {} });
    expect(out[0]).toMatchObject({ channel: 'tiktok', externalUserId: 'tt-user-1', handle: 'usuario_tt', providerMessageId: 'tt-msg-1', text: 'Tengo una multa de tránsito', type: 'text' });
  });
  it('registry resuelve los 4 canales', () => {
    for (const ch of ['whatsapp', 'messenger', 'instagram', 'tiktok'] as const) {
      expect(getAdapter(ch).channel).toBe(ch);
    }
  });
});
