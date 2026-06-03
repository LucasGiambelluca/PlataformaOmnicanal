import type { Channel } from '@pys/shared';
import type { ChannelAdapter } from './types.js';
import { whatsappAdapter } from './whatsapp.js';
import { messengerAdapter } from './messenger.js';
import { instagramAdapter } from './instagram.js';
import { tiktokAdapter } from './tiktok.js';

const ADAPTERS: Record<Channel, ChannelAdapter> = {
  whatsapp: whatsappAdapter,
  messenger: messengerAdapter,
  instagram: instagramAdapter,
  tiktok: tiktokAdapter,
};
export function getAdapter(channel: Channel): ChannelAdapter { return ADAPTERS[channel]; }
