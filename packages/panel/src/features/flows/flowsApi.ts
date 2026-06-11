import { api } from '../../lib/api.js';
import type { FlowDefinition } from '@pys/shared';

export type FlowRow = FlowDefinition & { createdAt: string; updatedAt: string };

/** Payload de creación/edición: la activación va SOLO por activate(). */
export type FlowUpsert = Pick<FlowDefinition, 'name' | 'trigger' | 'nodes' | 'edges'> & {
  viewport?: FlowDefinition['viewport'];
};

export const flowsApi = {
  list: () => api.get<FlowRow[]>('/flows'),
  get: (id: string) => api.get<FlowRow>(`/flows/${id}`),
  create: (body: FlowUpsert) => api.post<FlowRow>('/flows', body),
  update: (id: string, body: FlowUpsert) => api.put<FlowRow>(`/flows/${id}`, body),
  activate: (id: string) => api.post<FlowRow>(`/flows/${id}/activate`),
  remove: (id: string) => api.delete<void>(`/flows/${id}`),
};
