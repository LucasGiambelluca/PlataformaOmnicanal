import { NODE_TYPES, type FlowNode, type FlowEdge } from '@pys/shared';

export function validateGraph(nodes: FlowNode[], edges: FlowEdge[]): string[] {
  const errors: string[] = [];
  if (!nodes.some((n) => n.type === 'start')) errors.push('falta nodo start');
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (!(NODE_TYPES as readonly string[]).includes(n.type)) errors.push(`tipo de nodo desconocido: ${n.type}`);
  }
  for (const e of edges) {
    if (!ids.has(e.source)) errors.push(`edge ${e.id}: source inexistente ${e.source}`);
    if (!ids.has(e.target)) errors.push(`edge ${e.id}: target inexistente ${e.target}`);
  }
  return errors;
}
