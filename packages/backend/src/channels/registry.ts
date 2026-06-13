import type { Channel, Provider } from '@pys/shared';
import type { ChannelAdapter } from './types.js';
import { whatsappAdapter } from './whatsapp.js';
import { messengerAdapter } from './messenger.js';
import { instagramAdapter } from './instagram.js';
import { tiktokAdapter } from './tiktok.js';

const BY_CHANNEL: Record<Channel, ChannelAdapter> = {
  whatsapp: whatsappAdapter,
  messenger: messengerAdapter,
  instagram: instagramAdapter,
  tiktok: tiktokAdapter,
};

/** Resuelve el adapter por canal+proveedor. Evolution (WhatsApp) se integra en B2. */
export function getAdapter(channel: Channel, provider: Provider): ChannelAdapter {
  if (channel === 'whatsapp' && provider === 'evolution') {
    throw new Error('Provider evolution disponible en B2');
  }
  return BY_CHANNEL[channel];
}
