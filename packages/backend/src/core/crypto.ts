import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from './config.js';

const IV_LEN = 12;
const TAG_LEN = 16;

function key(): Buffer {
  const hex = config.channelsTokenKey;
  if (!hex || hex.length !== 64) throw new Error('CHANNELS_TOKEN_KEY ausente o inválida (se esperan 64 hex chars)');
  return Buffer.from(hex, 'hex');
}

/** AES-256-GCM → base64( iv[12] ‖ authTag[16] ‖ ciphertext ). */
export function encryptJson(obj: unknown): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const pt = Buffer.from(JSON.stringify(obj), 'utf8');
  const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString('base64');
}

export function decryptJson(blob: string): unknown {
  const buf = Buffer.from(blob, 'base64');
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ct = buf.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return JSON.parse(pt.toString('utf8'));
}
