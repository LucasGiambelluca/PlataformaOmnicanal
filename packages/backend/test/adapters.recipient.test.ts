import { describe, it, expect } from 'vitest';
import { whatsappAdapter } from '../src/channels/whatsapp.js';
import { messengerAdapter } from '../src/channels/messenger.js';

const waBody = {
  entry: [{ changes: [{ value: {
    metadata: { phone_number_id: 'PNID_1' },
    contacts: [{ profile: { name: 'Ana' }, wa_id: '549110001' }],
    messages: [{ from: '549110001', id: 'wamid.1', timestamp: '1780000000', type: 'text', text: { body: 'hola' } }],
  } }] }],
};

describe('adapters: recipientKey / recipientKeys', () => {
  it('whatsapp parseWebhook setea recipientKey = phone_number_id', () => {
    const inb = whatsappAdapter.parseWebhook({ body: waBody, headers: {} });
    expect(inb[0]!.recipientKey).toBe('PNID_1');
  });
  it('whatsapp recipientKeys lista los phone_number_id del payload', () => {
    expect(whatsappAdapter.recipientKeys({ body: waBody, headers: {} })).toEqual(['PNID_1']);
  });
  it('meta parseWebhook setea recipientKey = entry.id (pageId) y recipientKeys lo lista', () => {
    const metaBody = { entry: [{ id: 'PAGE_9', messaging: [{ sender: { id: 'u1' }, timestamp: 1, message: { mid: 'm1', text: 'hi' } }] }] };
    const inb = messengerAdapter.parseWebhook({ body: metaBody, headers: {} });
    expect(inb[0]!.recipientKey).toBe('PAGE_9');
    expect(messengerAdapter.recipientKeys({ body: metaBody, headers: {} })).toEqual(['PAGE_9']);
  });
});
