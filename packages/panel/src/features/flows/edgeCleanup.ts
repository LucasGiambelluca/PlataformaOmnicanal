import type { Edge } from '@xyflow/react';

/** Quita edges que salen de `nodeId` por un sourceHandle que ya no está en validHandles. */
export function cleanupEdges(edges: Edge[], nodeId: string, validHandles: string[]): Edge[] {
  return edges.filter((e) => {
    if (e.source !== nodeId) return true;
    if (e.sourceHandle == null) return true;
    return validHandles.includes(e.sourceHandle);
  });
}
