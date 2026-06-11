import { api } from '../../lib/api.js';
import type { Appointment } from '@pys/shared';

export const agendaApi = {
  list: (agentId?: string) => api.get<Appointment[]>(`/appointments${agentId ? `?agentId=${agentId}` : ''}`),
  cancel: (id: string) => api.post<{ ok: boolean }>(`/appointments/${id}/cancel`),
  complete: (id: string) => api.post<{ ok: boolean }>(`/appointments/${id}/complete`),
};
