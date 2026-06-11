import { describe, it, expect } from 'vitest';
import { encryptJson, decryptJson } from '../src/core/crypto.js';

describe('crypto AES-256-GCM', () => {
  it('round-trip: descifra lo que cifró', () => {
    const obj = { accessToken: 'sk-abc', phoneNumberId: '123' };
    const blob = encryptJson(obj);
    expect(decryptJson(blob)).toEqual(obj);
  });
  it('produce blob distinto cada vez (IV aleatorio)', () => {
    expect(encryptJson({ a: 1 })).not.toBe(encryptJson({ a: 1 }));
  });
  it('lanza si el blob fue alterado', () => {
    const blob = encryptJson({ a: 1 });
    const tampered = blob.slice(0, -4) + (blob.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA');
    expect(() => decryptJson(tampered)).toThrow();
  });
});
