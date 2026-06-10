import { describe, it, expect } from 'vitest';
import { cleanupEdges } from './edgeCleanup.js';

describe('cleanupEdges', () => {
  it('quita edges cuyo (source, sourceHandle) ya no existe entre los handles validos', () => {
    const edges = [
      { id: 'e1', source: 'n1', target: 'n2', sourceHandle: 'a' },
      { id: 'e2', source: 'n1', target: 'n3', sourceHandle: 'b' },
      { id: 'e3', source: 'n9', target: 'n2', sourceHandle: 'x' },
    ];
    const out = cleanupEdges(edges as never, 'n1', ['a']);
    expect(out.map((e) => e.id)).toEqual(['e1', 'e3']);
  });
  it('no toca edges del nodo sin sourceHandle', () => {
    const edges = [{ id: 'e1', source: 'n1', target: 'n2', sourceHandle: null }];
    const out = cleanupEdges(edges as never, 'n1', []);
    expect(out.map((e) => e.id)).toEqual(['e1']);
  });
});
