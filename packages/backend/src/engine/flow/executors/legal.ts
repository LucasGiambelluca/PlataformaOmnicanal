import type { Materia, Viabilidad, FollowUp, ConvState } from '@pys/shared';
import type { NodeExecutor } from '../types.js';

export const setMateriaExec: NodeExecutor = {
  type: 'setMateria',
  run: (node) => ({ actions: [{ kind: 'setMateria', materia: node.data.materia as Materia }] }),
};
export const setViabilidadExec: NodeExecutor = {
  type: 'setViabilidad',
  run: (node) => ({ actions: [{ kind: 'setViabilidad', viabilidad: node.data.viabilidad as Viabilidad }] }),
};
export const setFollowUpExec: NodeExecutor = {
  type: 'setFollowUp',
  run: (node) => ({ actions: [{ kind: 'setFollowUp', followUp: node.data.followUp as FollowUp }] }),
};
export const setStateExec: NodeExecutor = {
  type: 'setState',
  run: (node) => ({ actions: [{ kind: 'setState', state: node.data.state as ConvState }] }),
};
export const handoffExec: NodeExecutor = {
  type: 'handoff',
  run: (node) => ({ actions: [{ kind: 'handoff', reason: String(node.data.reason ?? 'handoff') }] }),
};
export const closeExec: NodeExecutor = {
  type: 'close',
  run: () => ({ actions: [{ kind: 'close' }], end: true }),
};
