import { api } from '../../lib/api.js';
import type { ConnectionStatus, ChannelCreds } from '@pys/shared';

export const connectionsApi = {
  list: () => api.get<ConnectionStatus[]>('/connections'),
  save: (channel: string, creds: ChannelCreds, isActive: boolean) =>
    api.put<ConnectionStatus>(`/connections/${channel}`, { creds, isActive }),
  test: (channel: string) => api.post<ConnectionStatus>(`/connections/${channel}/test`),
  remove: (channel: string) => api.delete<void>(`/connections/${channel}`),
};
