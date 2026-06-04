import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { verifyMetaSignature } from '../src/channels/signature.js';

describe('verifyMetaSignature', () => {
  const secret = 'app-secret';
  const raw = Buffer.from(JSON.stringify({ a: 1 }));
  const good = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  it('acepta firma válida', () => { expect(verifyMetaSignature(raw, good, secret)).toBe(true); });
  it('rechaza firma inválida', () => { expect(verifyMetaSignature(raw, 'sha256=deadbeef', secret)).toBe(false); });
  it('rechaza header ausente', () => { expect(verifyMetaSignature(raw, undefined, secret)).toBe(false); });
});
