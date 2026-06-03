import type { ConvState } from '@pys/shared';

const EDGES: Record<ConvState, ConvState[]> = {
  nuevo: ['calificando', 'estancada'],
  calificando: ['viable', 'no_viable', 'seguimiento', 'estancada'],
  viable: ['agendando', 'estancada'],
  no_viable: ['estancada'],
  agendando: ['estancada'],
  seguimiento: ['calificando', 'estancada'],
  estancada: [],
};

export function canTransition(from: ConvState, to: ConvState): boolean {
  if (from === to) return true;
  return EDGES[from]?.includes(to) ?? false;
}
