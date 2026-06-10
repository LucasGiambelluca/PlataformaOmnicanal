export interface WhatsappCreds { phoneNumberId: string; accessToken: string; verifyToken: string; appSecret: string }
export interface MetaCreds { pageAccessToken: string; pageId: string; igAccountId?: string; verifyToken: string; appSecret: string }
export interface TiktokCreds { appKey: string; appSecret: string; accessToken: string }
export type ChannelCreds = WhatsappCreds | MetaCreds | TiktokCreds;

export interface ConnectionStatus {
  channel: string;
  configured: boolean;
  isActive: boolean;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
}
