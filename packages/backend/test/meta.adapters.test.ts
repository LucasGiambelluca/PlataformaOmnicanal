import { describe, it, expect } from 'vitest';
import msgr from './fixtures/messenger.json';
import ig from './fixtures/instagram.json';
import { messengerAdapter } from '../src/channels/messenger.js';
import { instagramAdapter } from '../src/channels/instagram.js';

describe('meta adapters (messaging[])', () => {
  it('messenger parsea', () => {
    const out = messengerAdapter.parseWebhook({ body: msgr, headers: {} });
    expect(out[0]).toMatchObject({ channel: 'messenger', externalUserId: 'msgr-user-1', providerMessageId: 'mid.msgr.1', text: 'Me despidieron sin causa', type: 'text' });
  });
  it('instagram parsea', () => {
    const out = instagramAdapter.parseWebhook({ body: ig, headers: {} });
    expect(out[0]).toMatchObject({ channel: 'instagram', externalUserId: 'ig-user-1', providerMessageId: 'mid.ig.1', text: 'Consulta por jubilación', type: 'text' });
  });
});
