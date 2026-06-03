import { describe, it, expect } from 'vitest';
import { canTransition } from '../src/engine/machine.js';

describe('canTransition', () => {
  it('permite transiciones válidas', () => {
    expect(canTransition('nuevo', 'calificando')).toBe(true);
    expect(canTransition('calificando', 'viable')).toBe(true);
    expect(canTransition('viable', 'agendando')).toBe(true);
    expect(canTransition('seguimiento', 'calificando')).toBe(true);
  });
  it('permite ir a estancada desde cualquier estado activo', () => {
    expect(canTransition('nuevo', 'estancada')).toBe(true);
    expect(canTransition('viable', 'estancada')).toBe(true);
  });
  it('rechaza transiciones inválidas', () => {
    expect(canTransition('nuevo', 'agendando')).toBe(false);
    expect(canTransition('estancada', 'viable')).toBe(false);
  });
  it('permite no-op (mismo estado)', () => { expect(canTransition('viable', 'viable')).toBe(true); });
});
