import { useEffect, useState } from 'react';
import type { ConnectionStatus, ConnectionInput, Channel, Provider } from '@pys/shared';
import { connectionsApi } from './connectionsApi.js';
import { Button } from '../../ui/components.js';
import { useAuth } from '../../lib/auth.js';

const CHANNELS: { value: Channel; label: string }[] = [
  { value: 'whatsapp', label: 'WhatsApp' }, { value: 'instagram', label: 'Instagram' },
  { value: 'messenger', label: 'Messenger' }, { value: 'tiktok', label: 'TikTok' },
];
const PROVIDERS_BY_CHANNEL: Record<Channel, Provider[]> = {
  whatsapp: ['cloud_api', 'evolution'], instagram: ['meta'], messenger: ['meta'], tiktok: ['tiktok'],
};
const FIELDS: Record<string, { key: string; label: string; optional?: boolean }[]> = {
  whatsapp: [{ key: 'phoneNumberId', label: 'Phone Number ID' }, { key: 'accessToken', label: 'Access Token' }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  instagram: [{ key: 'pageAccessToken', label: 'Page Access Token' }, { key: 'pageId', label: 'Page ID' }, { key: 'igAccountId', label: 'IG Account ID', optional: true }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  messenger: [{ key: 'pageAccessToken', label: 'Page Access Token' }, { key: 'pageId', label: 'Page ID' }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  tiktok: [{ key: 'appKey', label: 'App Key' }, { key: 'appSecret', label: 'App Secret' }, { key: 'accessToken', label: 'Access Token' }],
};
const inputStyle: React.CSSProperties = { width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc', fontSize: 13, marginTop: 2 };

function AddConnection({ onSaved }: { onSaved: () => void }) {
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [provider, setProvider] = useState<Provider>('cloud_api');
  const [label, setLabel] = useState('');
  const [active, setActive] = useState(true);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const evolutionSelected = channel === 'whatsapp' && provider === 'evolution';

  async function save() {
    setBusy(true); setErr(null);
    try {
      const input: ConnectionInput = { channel, provider, label, isActive: active, flowId: null, creds: form as unknown as ConnectionInput['creds'] };
      await connectionsApi.create(input);
      setForm({}); setLabel(''); onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div style={{ border: '1px dashed #aaa', borderRadius: 10, padding: 16, background: '#fafafa', width: 340 }}>
      <b style={{ color: 'var(--navy)' }}>+ Nueva conexión</b>
      <div style={{ marginTop: 8 }}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Canal</label>
        <select style={inputStyle} value={channel} onChange={(e) => { const c = e.target.value as Channel; setChannel(c); setProvider(PROVIDERS_BY_CHANNEL[c][0]!); }}>
          {CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <div style={{ marginTop: 8 }}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Proveedor</label>
        <select style={inputStyle} value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
          {PROVIDERS_BY_CHANNEL[channel].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>
      <div style={{ marginTop: 8 }}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Nombre (label)</label>
        <input style={inputStyle} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ej: Previsionales" />
      </div>
      {evolutionSelected ? (
        <div style={{ fontSize: 12, color: '#a60', marginTop: 10 }}>Evolution (QR) disponible en B2 — próximamente.</div>
      ) : (FIELDS[channel] ?? []).map((f) => (
        <div key={f.key} style={{ marginTop: 8 }}>
          <label style={{ fontSize: 11, fontWeight: 700 }}>{f.label}{f.optional ? ' (opcional)' : ''}</label>
          <input style={inputStyle} type={f.key.toLowerCase().includes('secret') || f.key.toLowerCase().includes('token') ? 'password' : 'text'}
            value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
        </div>
      ))}
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, marginTop: 8 }}>
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Activa
      </label>
      {err && <div style={{ color: '#900', fontSize: 12, marginTop: 6 }}>{err}</div>}
      <div style={{ marginTop: 10 }}>
        <Button onClick={() => void save()} disabled={busy || evolutionSelected || !label}>{busy ? 'Guardando…' : 'Crear'}</Button>
      </div>
    </div>
  );
}

function ConnectionCard({ st, onSaved }: { st: ConnectionStatus; onSaved: () => void }) {
  const [active, setActive] = useState(st.isActive);
  async function toggle() { await connectionsApi.update(st.id, { isActive: !active }); setActive(!active); onSaved(); }
  async function test() { await connectionsApi.test(st.id); onSaved(); }
  async function remove() { if (!confirm(`¿Borrar la conexión "${st.label}"?`)) return; await connectionsApi.remove(st.id); onSaved(); }
  const dot = st.lastTestOk === false ? '🔴' : st.isActive ? '🟢' : '⚪';
  return (
    <div style={{ border: '1px solid #ddd', borderRadius: 10, padding: 16, background: '#fff', width: 340 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <b style={{ color: 'var(--navy)' }}>{st.label}</b>
        <span style={{ fontSize: 12 }}>{dot} {st.isActive ? 'activa' : 'inactiva'}</span>
      </div>
      <div style={{ fontSize: 11, color: '#888', marginTop: 4 }}>
        {st.channel} · {st.provider} · {st.identityKey ?? 'sin identityKey (recargá creds)'}
      </div>
      <div style={{ fontSize: 11, color: st.lastTestOk === false ? '#900' : '#888', marginTop: 4 }}>
        {st.lastTestAt ? (st.lastTestOk ? 'Último test: OK' : `Último test: ${st.lastTestError ?? 'error'}`) : 'Sin probar'}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <Button variant="ghost" onClick={() => void toggle()}>{active ? 'Desactivar' : 'Activar'}</Button>
        <Button variant="ghost" onClick={() => void test()}>Probar</Button>
        <Button variant="ghost" onClick={() => void remove()}>Borrar</Button>
      </div>
    </div>
  );
}

export function ConexionesPage() {
  const { user } = useAuth();
  const [list, setList] = useState<ConnectionStatus[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = () => connectionsApi.list().then(setList).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => { void load(); }, []);
  if (user && user.role !== 'admin') return <div style={{ padding: 24, color: 'var(--muted)' }}>Solo los administradores pueden configurar conexiones.</div>;

  return (
    <div style={{ padding: 20 }}>
      <h2 style={{ color: 'var(--navy)', marginTop: 0 }}>Conexiones de canales</h2>
      <p style={{ color: 'var(--muted)', fontSize: 13, maxWidth: 640 }}>
        Cada número/cuenta es una conexión. Las credenciales se guardan cifradas. Sin conexión activa, el número funciona en modo simulado.
      </p>
      {error && <div style={{ color: '#900', marginBottom: 10 }}>{error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        {list.map((st) => <ConnectionCard key={st.id} st={st} onSaved={() => void load()} />)}
        <AddConnection onSaved={() => void load()} />
      </div>
    </div>
  );
}
