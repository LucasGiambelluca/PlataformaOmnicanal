import { describe, it, expect } from 'vitest';
import { getAdapter } from '../src/channels/registry.js';

describe('getAdapter(channel, provider)', () => {
  it('whatsapp + cloud_api → adapter whatsapp', () => {
    expect(getAdapter('whatsapp', 'cloud_api').channel).toBe('whatsapp');
  });
  it('messenger → adapter messenger (provider meta)', () => {
    expect(getAdapter('messenger', 'meta').channel).toBe('messenger');
  });
  it('whatsapp + evolution lanza (B2)', () => {
    expect(() => getAdapter('whatsapp', 'evolution')).toThrow(/B2/);
  });
});
