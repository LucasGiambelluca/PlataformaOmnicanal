import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Minus } from 'lucide-react';
import { OFFICES, type User } from '@pys/shared';
import { api } from '../../lib/api.js';
import { Button } from '../../ui/components.js';

export function TeamPage() {
  const qc = useQueryClient();
  const team = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') });
  const [form, setForm] = useState({ nombre: '', email: '', password: '', phone: '', office: 'caba' });
  const create = useMutation({
    mutationFn: () => api.post('/users', { role: 'agente', ...form }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['users'] }); setForm({ nombre: '', email: '', password: '', phone: '', office: 'caba' }); },
  });
  const inp: React.CSSProperties = { border: '1px solid #d8dde4', borderRadius: 8, padding: '8px 10px', fontSize: 13 };
  return (
    <div style={{ padding: 'clamp(16px, 4vw, 24px)' }}>
      <h1 style={{ color: 'var(--navy)', fontWeight: 900 }}>Equipo</h1>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
        <input aria-label="nombre" placeholder="Nombre" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} style={inp} />
        <input aria-label="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} style={inp} />
        <input aria-label="password" placeholder="Contraseña inicial" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} style={inp} />
        <input aria-label="phone" placeholder="Teléfono" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} style={inp} />
        <select aria-label="office" value={form.office} onChange={(e) => setForm({ ...form, office: e.target.value })} style={inp}>{OFFICES.map((o) => <option key={o}>{o}</option>)}</select>
        <Button variant="gold" onClick={() => create.mutate()}>Crear agente</Button>
      </div>
      <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <table style={{ width: '100%', minWidth: 520, borderCollapse: 'collapse', background: '#fff' }}>
        <thead><tr style={{ textAlign: 'left', color: 'var(--muted)', fontSize: 12 }}><th style={{ padding: 8 }}>Nombre</th><th>Email</th><th>Teléfono</th><th>Oficina</th><th>Activo</th></tr></thead>
        <tbody>{team.data?.map((u) => (<tr key={u.id} style={{ borderTop: '1px solid var(--line)' }}><td style={{ padding: 8 }}>{u.nombre}</td><td>{u.email}</td><td>{u.phone ?? '—'}</td><td>{u.office ?? '—'}</td><td>{u.active ? <Check size={16} strokeWidth={2.2} color="#15803d" /> : <Minus size={16} color="var(--muted)" />}</td></tr>))}</tbody>
      </table>
      </div>
    </div>
  );
}
