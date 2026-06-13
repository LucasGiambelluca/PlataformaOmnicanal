import type { Channel, Provider } from './enums.js';

export interface WhatsappCreds { phoneNumberId: string; accessToken: string; verifyToken: string; appSecret: string }
export interface MetaCreds { pageAccessToken: string; pageId: string; igAccountId?: string; verifyToken: string; appSecret: string }
export interface TiktokCreds { appKey: string; appSecret: string; accessToken: string }
export type ChannelCreds = WhatsappCreds | MetaCreds | TiktokCreds;

export interface ConnectionStatus {
  id: string;
  channel: Channel;
  provider: Provider;
  label: string;
  identityKey: string | null;
  isActive: boolean;
  flowId: string | null;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}

export interface ConnectionInput {
  channel: Channel;
  provider: Provider;
  label: string;
  creds: ChannelCreds;
  isActive: boolean;
  flowId: string | null;
}
