import type { Channel, ChannelCreds, WhatsappCreds, MetaCreds } from '@pys/shared';

const GRAPH = 'https://graph.facebook.com/v20.0';

export async function testConnection(channel: Channel, creds: ChannelCreds): Promise<{ ok: boolean; error?: string }> {
  try {
    if (channel === 'whatsapp') {
      const c = creds as WhatsappCreds;
      const res = await fetch(`${GRAPH}/${c.phoneNumberId}?access_token=${encodeURIComponent(c.accessToken)}`);
      return res.ok ? { ok: true } : { ok: false, error: `Graph API ${res.status}` };
    }
    if (channel === 'instagram' || channel === 'messenger') {
      const c = creds as MetaCreds;
      const res = await fetch(`${GRAPH}/${c.pageId}?access_token=${encodeURIComponent(c.pageAccessToken)}`);
      return res.ok ? { ok: true } : { ok: false, error: `Graph API ${res.status}` };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Error de red al probar la conexión' };
  }
}
