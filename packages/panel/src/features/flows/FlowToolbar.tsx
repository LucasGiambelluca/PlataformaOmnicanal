import { CHANNELS, type Channel } from '@pys/shared';
import type { FlowTrigger } from '@pys/shared';
import { Button } from '../../ui/components.js';

interface Props {
  name: string;
  trigger: FlowTrigger;
  isActive: boolean;
  saving: boolean;
  onName: (v: string) => void;
  onTrigger: (t: FlowTrigger) => void;
  onSave: () => void;
  onActivate: () => void;
  onDelete: () => void;
}

const box: React.CSSProperties = { padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc', fontSize: 13 };

export function FlowToolbar({ name, trigger, isActive, saving, onName, onTrigger, onSave, onActivate, onDelete }: Props) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 8, borderBottom: '1px solid #ddd', background: '#fff', flexWrap: 'wrap' }}>
      <input style={{ ...box, fontWeight: 700, minWidth: 160 }} value={name} onChange={(e) => onName(e.target.value)} placeholder="Nombre del flujo" />
      <select style={box} value={trigger.channel} onChange={(e) => onTrigger({ ...trigger, channel: e.target.value as Channel })}>
        {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <select style={box} value={trigger.type} onChange={(e) => onTrigger({ ...trigger, type: e.target.value as FlowTrigger['type'] })}>
        <option value="channel">canal</option><option value="keyword">keyword</option><option value="wildcard">wildcard</option>
      </select>
      {trigger.type === 'keyword' && (
        <input style={box} value={trigger.keyword ?? ''} onChange={(e) => onTrigger({ ...trigger, keyword: e.target.value })} placeholder="keyword" />
      )}
      <span style={{ fontSize: 12, color: isActive ? 'green' : '#888' }}>{isActive ? '🟢 activo' : 'inactivo'}</span>
      <div style={{ flex: 1 }} />
      <Button variant="ghost" onClick={onActivate}>Activar</Button>
      <Button variant="ghost" onClick={onDelete}>Borrar</Button>
      <Button onClick={onSave} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
    </div>
  );
}
