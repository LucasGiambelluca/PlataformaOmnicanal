import type { ChannelAdapter, NormalizedInbound, OutboundMessage, SendResult, WebhookReq } from './types.js';
import type { MsgType, ChannelCreds, WhatsappCreds } from '@pys/shared';
import { config } from '../core/config.js';
import { simSend } from './sim-transport.js';

const TYPE_MAP: Record<string, MsgType> = { text: 'text', audio: 'audio', image: 'image', document: 'file', video: 'file', sticker: 'image' };

interface WaMessage { from: string; id: string; timestamp: string; type: string; text?: { body: string }; image?: { id: string; caption?: string }; audio?: { id: string }; document?: { id: string; caption?: string } }
interface WaValue { metadata?: { phone_number_id?: string }; contacts?: { profile?: { name?: string }; wa_id: string }[]; messages?: WaMessage[] }
interface WaBody { entry?: { changes?: { value?: WaValue }[] }[] }

export const whatsappAdapter: ChannelAdapter = {
  channel: 'whatsapp',
  verify(query) {
    if (query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === config.metaVerifyToken) {
      return { ok: true, challenge: query['hub.challenge'] };
    }
    return { ok: false };
  },
  parseWebhook(req: WebhookReq): NormalizedInbound[] {
    const body = req.body as WaBody;
    const out: NormalizedInbound[] = [];
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        const recipientKey = value?.metadata?.phone_number_id ?? '';
        const nameByWaId = new Map((value?.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? null]));
        for (const m of value?.messages ?? []) {
          const type = TYPE_MAP[m.type] ?? 'text';
          const text = m.text?.body ?? m.image?.caption ?? m.document?.caption ?? null;
          const mediaId = m.image?.id ?? m.audio?.id ?? m.document?.id ?? null;
          out.push({
            channel: 'whatsapp', recipientKey, externalUserId: m.from, handle: nameByWaId.get(m.from) ?? null,
            providerMessageId: m.id, timestamp: Number(m.timestamp) * 1000, type,
            text, mediaUrl: mediaId,
          });
        }
      }
    }
    return out;
  },
  recipientKeys(req: WebhookReq): string[] {
    const body = req.body as WaBody;
    const keys = new Set<string>();
    for (const entry of body.entry ?? [])
      for (const change of entry.changes ?? [])
        if (change.value?.metadata?.phone_number_id) keys.add(change.value.metadata.phone_number_id);
    return [...keys];
  },
  async send(msg: OutboundMessage, creds?: ChannelCreds): Promise<SendResult> {
    if (!creds) return simSend(msg);
    const c = creds as WhatsappCreds;
    try {
      const res = await fetch(`https://graph.facebook.com/v20.0/${c.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${c.accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: msg.externalUserId, type: 'text', text: { body: msg.text } }),
      });
      const json = (await res.json()) as { messages?: { id: string }[] };
      return { ok: res.ok, providerMessageId: json.messages?.[0]?.id ?? null };
    } catch {
      // Mensaje fijo: el error de fetch puede incluir la URL/headers con el token.
      return { ok: false, providerMessageId: null, error: 'Error de red al enviar' };
    }
  },
};
