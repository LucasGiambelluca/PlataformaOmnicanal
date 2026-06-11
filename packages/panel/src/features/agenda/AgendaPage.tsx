import { useState } from 'react';
import { CitasTab } from './CitasTab.js';
import { DisponibilidadTab } from './DisponibilidadTab.js';

export function AgendaPage() {
  const [tab, setTab] = useState<'citas' | 'disp'>('citas');
  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '8px 16px', border: 'none', background: 'transparent', cursor: 'pointer',
    borderBottom: active ? '2px solid var(--gold)' : '2px solid transparent',
    color: active ? 'var(--navy)' : '#888', fontWeight: active ? 700 : 400,
  });
  return (
    <div style={{ padding: 20 }}>
      <h2 style={{ color: 'var(--navy)', marginTop: 0 }}>Agenda</h2>
      <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid #eee', marginBottom: 16 }}>
        <button style={tabStyle(tab === 'citas')} onClick={() => setTab('citas')}>Citas</button>
        <button style={tabStyle(tab === 'disp')} onClick={() => setTab('disp')}>Disponibilidad</button>
      </div>
      {tab === 'citas' ? <CitasTab /> : <DisponibilidadTab />}
    </div>
  );
}
