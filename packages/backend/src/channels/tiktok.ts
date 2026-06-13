import type { ChannelAdapter, NormalizedInbound, OutboundMessage, SendResult, WebhookReq } from './types.js';
import type { MsgType, ChannelCreds } from '@pys/shared';
import { simSend } from './sim-transport.js';

interface TtBody { data?: { user?: { open_id: string; nickname?: string }; message?: { id: string; create_time: number; type: string; content: string; media_url?: string } } }
const TYPE_MAP: Record<string, MsgType> = { text: 'text', audio: 'audio', image: 'image', file: 'file' };

export const tiktokAdapter: ChannelAdapter = {
  channel: 'tiktok',
  verify(query) {
    return query['challenge'] ? { ok: true, challenge: query['challenge'] } : { ok: true };
  },
  parseWebhook(req: WebhookReq): NormalizedInbound[] {
    const body = req.body as TtBody;
    const m = body.data?.message;
    const u = body.data?.user;
    if (!m || !u) return [];
    return [{
      channel: 'tiktok', recipientKey: '', externalUserId: u.open_id, handle: u.nickname ?? null,
      providerMessageId: m.id, timestamp: m.create_time * 1000, type: TYPE_MAP[m.type] ?? 'text',
      text: m.content ?? null, mediaUrl: m.media_url ?? null,
    }];
  },
  recipientKeys(_req: WebhookReq): string[] { return []; },
  async send(msg: OutboundMessage, creds?: ChannelCreds): Promise<SendResult> {
    if (!creds) return simSend(msg);
    return { ok: false, providerMessageId: null, error: 'TikTok send no implementado (stub)' };
  },
};
