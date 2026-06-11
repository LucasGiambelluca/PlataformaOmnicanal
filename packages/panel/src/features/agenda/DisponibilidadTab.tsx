import { useEffect, useState } from 'react';
import type { AgentSchedule, AvailabilityRow } from '@pys/shared';
import { MATERIAS } from '@pys/shared';
import { schedulingApi } from './schedulingApi.js';
import { Button } from '../../ui/components.js';
import { useAuth } from '../../lib/auth.js';

const DOW = [['Lun', 1], ['Mar', 2], ['Mié', 3], ['Jue', 4], ['Vie', 5], ['Sáb', 6], ['Dom', 0]] as const;
const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0); };

export function DisponibilidadTab() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [agents, setAgents] = useState<AgentSchedule[]>([]);
  const [sel, setSel] = useState<string>('self');
  const [days, setDays] = useState<Set<number>>(new Set());
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('18:00');
  const [dur, setDur] = useState(30);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => schedulingApi.agents().then((a) => {
    setAgents(a);
    const mine = isAdmin ? a.find((x) => x.agentId === sel) ?? a[0] : a[0];
    if (mine) {
      if (isAdmin && sel === 'self') setSel(mine.agentId);
      setDays(new Set(mine.availability.map((v) => v.weekday)));
      setDur(mine.slotDurationMin);
      const first = mine.availability[0];
      if (first) { setStart(toHHMM(first.startMin)); setEnd(toHHMM(first.endMin)); }
    }
  }).catch(() => {});
  useEffect(() => { void load(); }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(wd: number) { const n = new Set(days); n.has(wd) ? n.delete(wd) : n.add(wd); setDays(n); }
  async function save() {
    const availability: AvailabilityRow[] = [...days].map((weekday) => ({ weekday, startMin: toMin(start), endMin: toMin(end) }));
    const target = isAdmin ? sel : 'self';
    await schedulingApi.putAvailability(target, dur, availability);
    setMsg('Guardado'); setTimeout(() => setMsg(null), 1500);
  }

  return (
    <div style={{ maxWidth: 560 }}>
      {isAdmin && (
        <div style={{ marginBottom: 12 }}>
          <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)' }}>Abogado</label><br />
          <select value={sel} onChange={(e) => setSel(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc' }}>
            {agents.map((a) => <option key={a.agentId} value={a.agentId}>{a.nombre}</option>)}
          </select>
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {DOW.map(([label, wd]) => (
          <label key={wd} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={days.has(wd)} onChange={() => toggle(wd)} /> {label}
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
        <div><label style={{ fontSize: 12 }}>Desde</label><br /><input type="time" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div><label style={{ fontSize: 12 }}>Hasta</label><br /><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        <div><label style={{ fontSize: 12 }}>Duración (min)</label><br /><input type="number" value={dur} onChange={(e) => setDur(Number(e.target.value))} style={{ width: 70 }} /></div>
      </div>
      <Button onClick={() => void save()}>Guardar disponibilidad</Button>
      {msg && <span style={{ marginLeft: 10, color: '#1a7f37' }}>{msg}</span>}
      {isAdmin && <MateriaMap agents={agents} onSaved={load} />}
    </div>
  );
}

function MateriaMap({ agents, onSaved }: { agents: AgentSchedule[]; onSaved: () => void }) {
  const [map, setMap] = useState<Record<string, string>>({});
  useEffect(() => {
    const m: Record<string, string> = {};
    for (const a of agents) for (const mat of a.materias) m[mat] = a.agentId;
    setMap(m);
  }, [agents]);
  async function save() {
    const arr = Object.entries(map).filter(([, v]) => v).map(([materia, agentId]) => ({ materia: materia as (typeof MATERIAS)[number], agentId }));
    await schedulingApi.putMateriaMap(arr); onSaved();
  }
  return (
    <div style={{ marginTop: 24, borderTop: '1px solid #eee', paddingTop: 16 }}>
      <b style={{ color: 'var(--navy)' }}>Materia → Abogado</b>
      <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 6, marginTop: 10 }}>
        {MATERIAS.map((mat) => (
          <MateriaRow key={mat} mat={mat} value={map[mat] ?? ''} agents={agents} onChange={(v) => setMap({ ...map, [mat]: v })} />
        ))}
      </div>
      <div style={{ marginTop: 12 }}><Button onClick={() => void save()}>Guardar mapeo</Button></div>
    </div>
  );
}
function MateriaRow({ mat, value, agents, onChange }: { mat: string; value: string; agents: AgentSchedule[]; onChange: (v: string) => void }) {
  return (<>
    <div style={{ fontSize: 13, alignSelf: 'center' }}>{mat}</div>
    <select value={value} onChange={(e) => onChange(e.target.value)} style={{ padding: '4px 6px', borderRadius: 6, border: '1px solid #ccc' }}>
      <option value="">— (todos)</option>
      {agents.map((a) => <option key={a.agentId} value={a.agentId}>{a.nombre}</option>)}
    </select>
  </>);
}
