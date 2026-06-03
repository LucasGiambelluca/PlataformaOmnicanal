import type { OutboundMessage, SendResult } from './types.js';

let counter = 0;
export async function simSend(_msg: OutboundMessage): Promise<SendResult> {
  counter += 1;
  return { ok: true, providerMessageId: `sim-${counter}` };
}
