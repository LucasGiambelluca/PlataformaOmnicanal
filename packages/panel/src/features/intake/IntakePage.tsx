import { useState } from 'react';
import { Check } from 'lucide-react';
import { MATERIAS, type Materia } from '@pys/shared';
import { api } from '../../lib/api.js';
import { Button } from '../../ui/components.js';

export function IntakePage() {
  const [nombre, setNombre] = useState('');
  const [dni, setDni] = useState('');
  const [materia, setMateria] = useState<Materia>('transito');
  const [zona, setZona] = useState('GBA');
  const [resumen, setResumen] = useState('');
  const [fechaHecho, setFechaHecho] = useState('');
  const [saved, setSaved] = useState(false);

  async function save() {
    await api.post('/intake', { materia, nombre, dni: dni || undefined, zona, resumen: resumen || undefined, campos: fechaHecho ? { fechaHecho } : {} });
    setSaved(true);
  }
  const card: React.CSSProperties = { background: '#fff', border: '1px solid #ececec', borderRadius: 11, padding: 18, marginBottom: 14 };
  const inp: React.CSSProperties = { border: '1px solid #d8dde4', borderRadius: 8, padding: '8px 10px', fontSize: 13, width: '100%' };
  return (
    <div style={{ padding: 'clamp(16px, 4vw, 24px)', maxWidth: 760 }}>
      <h1 style={{ color: 'var(--navy)', fontWeight: 900 }}>Nueva ficha de recepción</h1>
      <div style={card}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Nombre y apellido
          <input aria-label="nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} style={inp} /></label>
        <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
          <label style={{ flex: 1, fontSize: 11, fontWeight: 700 }}>DNI<input aria-label="dni" value={dni} onChange={(e) => setDni(e.target.value)} style={inp} /></label>
          <label style={{ flex: 1, fontSize: 11, fontWeight: 700 }}>Zona
            <select aria-label="zona" value={zona} onChange={(e) => setZona(e.target.value)} style={inp}><option>GBA</option><option>Interior</option><option>CABA</option></select></label>
        </div>
      </div>
      <div style={card}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Materia
          <select aria-label="materia" value={materia} onChange={(e) => setMateria(e.target.value as Materia)} style={inp}>{MATERIAS.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
        {materia === 'transito' && (
          <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginTop: 12 }}>Fecha del hecho
            <input aria-label="fecha del hecho" type="date" value={fechaHecho} onChange={(e) => setFechaHecho(e.target.value)} style={inp} /></label>
        )}
        <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginTop: 12 }}>Resumen del caso
          <textarea aria-label="resumen" value={resumen} onChange={(e) => setResumen(e.target.value)} style={{ ...inp, minHeight: 60 }} /></label>
      </div>
      <Button variant="gold" onClick={() => void save()}>Guardar ficha</Button>
      {saved && <span style={{ marginLeft: 12, color: 'var(--gold-ink)', display: 'inline-flex', alignItems: 'center', gap: 5, verticalAlign: 'middle' }}><Check size={16} strokeWidth={2.2} /> Ficha guardada</span>}
    </div>
  );
}
