import { NODE_TYPES, type FlowNode, type FlowEdge } from '@pys/shared';

function handlesOf(node: FlowNode): string[] {
  if (node.type === 'switch') return ((node.data.cases as { handle: string }[] | undefined) ?? []).map((c) => c.handle);
  if (node.type === 'keyword') return ((node.data.groups as { handle: string }[] | undefined) ?? []).map((g) => g.handle);
  if (node.type === 'aiOrchestrator') return ((node.data.intents as { handle: string }[] | undefined) ?? []).map((i) => i.handle);
  return [];
}

export function validateGraph(nodes: FlowNode[], edges: FlowEdge[]): string[] {
  const errors: string[] = [];
  if (!nodes.some((n) => n.type === 'start')) errors.push('falta nodo start');
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (!(NODE_TYPES as readonly string[]).includes(n.type)) errors.push(`tipo de nodo desconocido: ${n.type}`);
    if (n.type === 'aiOrchestrator' && handlesOf(n).length === 0) errors.push(`nodo ${n.id}: aiOrchestrator sin intents`);
    const hs = handlesOf(n);
    if (new Set(hs).size !== hs.length) errors.push(`nodo ${n.id}: handles de rama duplicados`);
  }
  for (const e of edges) {
    if (!ids.has(e.source)) errors.push(`edge ${e.id}: source inexistente ${e.source}`);
    if (!ids.has(e.target)) errors.push(`edge ${e.id}: target inexistente ${e.target}`);
  }
  return errors;
}
