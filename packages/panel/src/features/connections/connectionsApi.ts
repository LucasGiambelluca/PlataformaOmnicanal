import { api } from '../../lib/api.js';
import type { ConnectionStatus, ConnectionInput } from '@pys/shared';

export const connectionsApi = {
  list: () => api.get<ConnectionStatus[]>('/connections'),
  create: (input: ConnectionInput) => api.post<ConnectionStatus>('/connections', input),
  update: (id: string, patch: Partial<Pick<ConnectionInput, 'label' | 'isActive' | 'flowId' | 'creds'>>) =>
    api.put<ConnectionStatus>(`/connections/${id}`, patch),
  test: (id: string) => api.post<ConnectionStatus>(`/connections/${id}/test`),
  remove: (id: string) => api.delete<void>(`/connections/${id}`),
};
