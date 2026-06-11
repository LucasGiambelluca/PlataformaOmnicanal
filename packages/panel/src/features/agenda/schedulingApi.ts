import { api } from '../../lib/api.js';
import type { AgentSchedule, AvailabilityRow, Materia } from '@pys/shared';

export const schedulingApi = {
  agents: () => api.get<AgentSchedule[]>('/scheduling/agents'),
  putAvailability: (agentId: string, slotDurationMin: number, availability: AvailabilityRow[]) =>
    api.put<{ ok: boolean }>(`/scheduling/agents/${agentId}/availability`, { slotDurationMin, availability }),
  putMateriaMap: (map: { materia: Materia; agentId: string }[]) =>
    api.put<{ ok: boolean }>('/scheduling/materia-map', { map }),
};
