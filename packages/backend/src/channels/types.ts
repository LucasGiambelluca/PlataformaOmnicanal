import type { Channel, MsgType, ChannelCreds } from '@pys/shared';

export interface NormalizedInbound {
  channel: Channel;
  recipientKey: string;
  externalUserId: string;
  handle: string | null;
  providerMessageId: string;
  timestamp: number;
  type: MsgType;
  text: string | null;
  mediaUrl: string | null;
}
export interface OutboundMessage { channel: Channel; externalUserId: string; text: string; }
export interface SendResult { providerMessageId: string | null; ok: boolean; error?: string }
export interface WebhookReq { body: unknown; headers: Record<string, string | undefined> }
export interface ChannelAdapter {
  channel: Channel;
  verify(query: Record<string, string | undefined>): { ok: boolean; challenge?: string };
  parseWebhook(req: WebhookReq): NormalizedInbound[];
  recipientKeys(req: WebhookReq): string[];
  send(msg: OutboundMessage, creds?: ChannelCreds): Promise<SendResult>;
}
