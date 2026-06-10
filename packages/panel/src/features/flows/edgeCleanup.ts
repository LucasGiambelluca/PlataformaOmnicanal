import type { Edge } from '@xyflow/react';

/**
 * Handles de salida (sourceHandle) que muestra cada tipo de nodo. [] = un source default sin id.
 * Fuente única: la usan tanto el render de nodos (nodeTypes) como la limpieza de edges (builder),
 * para que canvas y cleanup nunca diverjan.
 */
export function branchHandles(type: string, data: Record<string, unknown>): string[] {
  if (type === 'condition') return ['true', 'false'];
  if (type === 'switch') return [...((data.cases as { handle: string }[] | undefined) ?? []).map((c) => c.handle), 'default'];
  if (type === 'keyword') return [...((data.groups as { handle: string }[] | undefined) ?? []).map((g) => g.handle), 'none'];
  if (type === 'aiOrchestrator') return [...((data.intents as { handle: string }[] | undefined) ?? []).map((i) => i.handle), 'fallback'];
  return [];
}

/** Quita edges que salen de `nodeId` por un sourceHandle que ya no está en validHandles. */
export function cleanupEdges(edges: Edge[], nodeId: string, validHandles: string[]): Edge[] {
  return edges.filter((e) => {
    if (e.source !== nodeId) return true;
    if (e.sourceHandle == null) return true;
    return validHandles.includes(e.sourceHandle);
  });
}
