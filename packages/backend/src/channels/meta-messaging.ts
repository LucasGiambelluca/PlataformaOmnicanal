import type { Channel, ChannelCreds, MetaCreds } from '@pys/shared';
import type { ChannelAdapter, NormalizedInbound, OutboundMessage, SendResult, WebhookReq } from './types.js';
import { config } from '../core/config.js';
import { simSend } from './sim-transport.js';

interface MetaMsg { sender: { id: string }; timestamp: number; message?: { mid: string; text?: string; attachments?: { type: string; payload?: { url?: string } }[] } }
interface MetaBody { entry?: { id?: string; messaging?: MetaMsg[] }[] }

export function makeMetaAdapter(channel: Channel): ChannelAdapter {
  return {
    channel,
    verify(query) {
      if (query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === config.metaVerifyToken) return { ok: true, challenge: query['hub.challenge'] };
      return { ok: false };
    },
    parseWebhook(req: WebhookReq): NormalizedInbound[] {
      const body = req.body as MetaBody;
      const out: NormalizedInbound[] = [];
      for (const entry of body.entry ?? []) {
        const recipientKey = entry.id ?? '';
        for (const m of entry.messaging ?? []) {
          if (!m.message) continue;
          const att = m.message.attachments?.[0];
          const type = att ? (att.type === 'image' ? 'image' : att.type === 'audio' ? 'audio' : 'file') : 'text';
          out.push({
            channel, recipientKey, externalUserId: m.sender.id, handle: null, providerMessageId: m.message.mid,
            timestamp: m.timestamp, type, text: m.message.text ?? null, mediaUrl: att?.payload?.url ?? null,
          });
        }
      }
      return out;
    },
    recipientKeys(req: WebhookReq): string[] {
      const body = req.body as MetaBody;
      const keys = new Set<string>();
      for (const entry of body.entry ?? []) if (entry.id) keys.add(entry.id);
      return [...keys];
    },
    async send(msg: OutboundMessage, creds?: ChannelCreds): Promise<SendResult> {
      if (!creds) return simSend(msg);
      const c = creds as MetaCreds;
      try {
        const res = await fetch(`https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(c.pageAccessToken)}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ recipient: { id: msg.externalUserId }, message: { text: msg.text } }),
        });
        const json = (await res.json()) as { message_id?: string };
        return { ok: res.ok, providerMessageId: json.message_id ?? null };
      } catch { return { ok: false, providerMessageId: null, error: 'Error de red al enviar' }; }
    },
  };
}
