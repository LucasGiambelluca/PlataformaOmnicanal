import { useEffect, useState } from 'react';
import type { Appointment, AgentSchedule } from '@pys/shared';
import { agendaApi } from './agendaApi.js';
import { schedulingApi } from './schedulingApi.js';
import { Button } from '../../ui/components.js';
import { useAuth } from '../../lib/auth.js';

const STATUS_COLOR: Record<string, string> = { pendiente: '#b8860b', confirmada: '#1a7f37', cancelada: '#900', realizada: '#555', no_show: '#900' };

export function CitasTab() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [list, setList] = useState<Appointment[]>([]);
  const [agents, setAgents] = useState<AgentSchedule[]>([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = () => agendaApi.list(isAdmin && filter ? filter : undefined).then(setList).catch((e) => setError(String(e)));
  useEffect(() => { void load(); }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isAdmin) schedulingApi.agents().then(setAgents).catch(() => {}); }, [isAdmin]);

  async function act(id: string, kind: 'cancel' | 'complete') {
    if (kind === 'cancel' && !confirm('¿Cancelar esta cita?')) return;
    await (kind === 'cancel' ? agendaApi.cancel(id) : agendaApi.complete(id));
    void load();
  }
  const fmt = (iso: string) => new Date(iso).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div>
      {isAdmin && (
        <div style={{ marginBottom: 12 }}>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc' }}>
            <option value="">Todos los abogados</option>
            {agents.map((a) => <option key={a.agentId} value={a.agentId}>{a.nombre}</option>)}
          </select>
        </div>
      )}
      {error && <div style={{ color: '#900' }}>{error}</div>}
      {list.length === 0 ? <div style={{ color: '#888' }}>No hay citas próximas.</div> : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr style={{ textAlign: 'left', color: 'var(--navy)' }}>
            <th style={{ padding: 8 }}>Fecha/hora</th><th>Lead</th><th>Abogado</th><th>Sede</th><th>Estado</th><th></th>
          </tr></thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id} style={{ borderTop: '1px solid #eee' }}>
                <td style={{ padding: 8 }}>{fmt(a.scheduledAt)}</td>
                <td>{a.contactName}</td>
                <td>{a.agentNombre ?? '—'}</td>
                <td>{a.office}</td>
                <td><span style={{ color: STATUS_COLOR[a.status] ?? '#555', fontWeight: 700 }}>{a.status}</span></td>
                <td style={{ display: 'flex', gap: 6 }}>
                  {a.status === 'pendiente' || a.status === 'confirmada' ? (
                    <>
                      <Button variant="ghost" onClick={() => void act(a.id, 'complete')}>Realizada</Button>
                      <Button variant="ghost" onClick={() => void act(a.id, 'cancel')}>Cancelar</Button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
