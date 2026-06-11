import type { Node } from '@xyflow/react';
import { MATERIAS, VIABILIDAD, FOLLOW_UP, CONV_STATE } from '@pys/shared';

type Data = Record<string, unknown>;
interface Props { node: Node | null; onChange: (data: Data) => void }

const inputStyle: React.CSSProperties = { width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc', fontSize: 13, marginTop: 2 };
const labelStyle: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: 'var(--navy)', marginTop: 10, display: 'block' };

export function NodeConfigPanel({ node, onChange }: Props) {
  if (!node) return <div style={{ padding: 14, color: '#888', fontSize: 13 }}>Seleccioná un nodo para editar.</div>;
  const type = node.type as string;
  const d = (node.data as Data) ?? {};
  const set = (patch: Data) => onChange({ ...d, ...patch });

  return (
    <div style={{ padding: 14, overflow: 'auto', fontSize: 13 }}>
      <b style={{ color: 'var(--navy)' }}>{type}</b>

      {(type === 'message' || type === 'question') && (
        <>
          <label style={labelStyle}>Texto {type === 'question' && '(vacío = solo espera)'}</label>
          <textarea style={inputStyle} rows={3} value={String(d.text ?? '')} onChange={(e) => set({ text: e.target.value })} />
        </>
      )}
      {type === 'question' && (
        <>
          <label style={labelStyle}>Variable</label>
          <input style={inputStyle} value={String(d.varName ?? '')} onChange={(e) => set({ varName: e.target.value })} />
        </>
      )}

      {type === 'condition' && (
        <>
          <label style={labelStyle}>Variable</label>
          <input style={inputStyle} value={String(d.varName ?? '')} onChange={(e) => set({ varName: e.target.value })} />
          <label style={labelStyle}>Operador</label>
          <select style={inputStyle} value={String(d.op ?? 'equals')} onChange={(e) => set({ op: e.target.value })}>
            <option value="equals">equals</option><option value="not_equals">not_equals</option><option value="contains">contains</option>
          </select>
          <label style={labelStyle}>Valor</label>
          <input style={inputStyle} value={String(d.value ?? '')} onChange={(e) => set({ value: e.target.value })} />
        </>
      )}

      {type === 'switch' && (
        <ListEditor title="Casos (value → handle)" items={(d.cases as Record<string, string>[]) ?? []}
          fields={['value', 'handle']} onChange={(cases) => set({ cases })} />
      )}
      {type === 'keyword' && (
        <KeywordEditor groups={(d.groups as { handle: string; patterns: string[] }[]) ?? []} onChange={(groups) => set({ groups })} />
      )}

      {type === 'setMateria' && <Enum label="Materia" value={String(d.materia ?? '')} options={MATERIAS} onChange={(v) => set({ materia: v })} />}
      {type === 'setViabilidad' && <Enum label="Viabilidad" value={String(d.viabilidad ?? '')} options={VIABILIDAD} onChange={(v) => set({ viabilidad: v })} />}
      {type === 'setFollowUp' && <Enum label="Seguimiento" value={String(d.followUp ?? '')} options={FOLLOW_UP} onChange={(v) => set({ followUp: v })} />}
      {type === 'setState' && <Enum label="Estado" value={String(d.state ?? '')} options={CONV_STATE} onChange={(v) => set({ state: v })} />}
      {type === 'handoff' && (<><label style={labelStyle}>Motivo</label><input style={inputStyle} value={String(d.reason ?? '')} onChange={(e) => set({ reason: e.target.value })} /></>)}

      {type === 'agendarCita' && (
        <>
          <label style={labelStyle}>Días a futuro a ofrecer</label>
          <input style={inputStyle} type="number" value={String(d.daysAhead ?? 14)} onChange={(e) => set({ daysAhead: Number(e.target.value) })} />
          <label style={labelStyle}>Cuántos turnos ofrecer</label>
          <input style={inputStyle} type="number" value={String(d.slotsToOffer ?? 5)} onChange={(e) => set({ slotsToOffer: Number(e.target.value) })} />
          <div style={{ color: '#888', marginTop: 8, fontSize: 12 }}>La materia se toma de la conversación (nodos previos).</div>
        </>
      )}

      {type === 'aiOrchestrator' && (
        <>
          <label style={labelStyle}>API key (OpenAI)</label>
          <input style={inputStyle} type="password" value={String(d.apiKey ?? '')} onChange={(e) => set({ apiKey: e.target.value })} />
          <label style={labelStyle}>Modelo</label>
          <input style={inputStyle} value={String(d.model ?? 'gpt-4o')} onChange={(e) => set({ model: e.target.value })} />
          <label style={labelStyle}>System prompt</label>
          <textarea style={inputStyle} rows={3} value={String(d.systemPrompt ?? '')} onChange={(e) => set({ systemPrompt: e.target.value })} />
          <label style={labelStyle}>Variable de salida (opcional)</label>
          <input style={inputStyle} value={String(d.outputVar ?? '')} onChange={(e) => set({ outputVar: e.target.value })} />
          <ListEditor title="Intenciones (handle → description)" items={(d.intents as Record<string, string>[]) ?? []}
            fields={['handle', 'description']} onChange={(intents) => set({ intents })} />
        </>
      )}

      {(type === 'close' || type === 'start' || type === 'aiAgent') && (
        <div style={{ color: '#888', marginTop: 10 }}>Sin configuración.</div>
      )}
    </div>
  );
}

function Enum({ label, value, options, onChange }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void }) {
  return (<><label style={labelStyle}>{label}</label>
    <select style={inputStyle} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>{options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select></>);
}

function ListEditor({ title, items, fields, onChange }: { title: string; items: Record<string, string>[]; fields: string[]; onChange: (items: Record<string, string>[]) => void }) {
  const update = (i: number, f: string, v: string) => onChange(items.map((it, j) => (j === i ? { ...it, [f]: v } : it)));
  return (
    <div style={{ marginTop: 10 }}>
      <label style={labelStyle}>{title}</label>
      {items.map((it, i) => (
        <div key={i} style={{ display: 'flex', gap: 4, marginTop: 4 }}>
          {fields.map((f) => <input key={f} style={{ ...inputStyle, marginTop: 0 }} placeholder={f} value={it[f] ?? ''} onChange={(e) => update(i, f, e.target.value)} />)}
          <button onClick={() => onChange(items.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button style={{ marginTop: 6 }} onClick={() => onChange([...items, Object.fromEntries(fields.map((f) => [f, '']))])}>+ Agregar</button>
    </div>
  );
}

function KeywordEditor({ groups, onChange }: { groups: { handle: string; patterns: string[] }[]; onChange: (g: { handle: string; patterns: string[] }[]) => void }) {
  const setGroup = (i: number, patch: Partial<{ handle: string; patterns: string[] }>) => onChange(groups.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  return (
    <div style={{ marginTop: 10 }}>
      <label style={labelStyle}>Grupos de palabras</label>
      {groups.map((g, i) => (
        <div key={i} style={{ border: '1px solid #eee', borderRadius: 6, padding: 6, marginTop: 6 }}>
          <div style={{ display: 'flex', gap: 4 }}>
            <input style={{ ...inputStyle, marginTop: 0 }} placeholder="handle" value={g.handle} onChange={(e) => setGroup(i, { handle: e.target.value })} />
            <button onClick={() => onChange(groups.filter((_, j) => j !== i))}>✕</button>
          </div>
          <input style={inputStyle} placeholder="patrones (coma)" value={g.patterns.join(',')} onChange={(e) => setGroup(i, { patterns: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
        </div>
      ))}
      <button style={{ marginTop: 6 }} onClick={() => onChange([...groups, { handle: '', patterns: [] }])}>+ Grupo</button>
    </div>
  );
}
