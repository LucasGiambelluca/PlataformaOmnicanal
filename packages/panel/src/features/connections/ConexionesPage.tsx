import { useEffect, useState } from 'react';
import type { ConnectionStatus, ChannelCreds } from '@pys/shared';
import { connectionsApi } from './connectionsApi.js';
import { Button } from '../../ui/components.js';
import { useAuth } from '../../lib/auth.js';

const FIELDS: Record<string, { key: string; label: string; optional?: boolean }[]> = {
  whatsapp: [{ key: 'phoneNumberId', label: 'Phone Number ID' }, { key: 'accessToken', label: 'Access Token' }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  instagram: [{ key: 'pageAccessToken', label: 'Page Access Token' }, { key: 'pageId', label: 'Page ID' }, { key: 'igAccountId', label: 'IG Account ID', optional: true }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  messenger: [{ key: 'pageAccessToken', label: 'Page Access Token' }, { key: 'pageId', label: 'Page ID' }, { key: 'verifyToken', label: 'Verify Token' }, { key: 'appSecret', label: 'App Secret' }],
  tiktok: [{ key: 'appKey', label: 'App Key' }, { key: 'appSecret', label: 'App Secret' }, { key: 'accessToken', label: 'Access Token' }],
};
const LABEL: Record<string, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger', tiktok: 'TikTok' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc', fontSize: 13, marginTop: 2 };

function ChannelCard({ st, onSaved }: { st: ConnectionStatus; onSaved: () => void }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [active, setActive] = useState(st.isActive);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fields = FIELDS[st.channel] ?? [];

  async function save() {
    setBusy(true); setErr(null);
    try {
      await connectionsApi.save(st.channel, form as unknown as ChannelCreds, active);
      setForm({}); onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function test() { setErr(null); try { await connectionsApi.test(st.channel); onSaved(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } }
  async function remove() { if (!confirm(`¿Borrar la conexión ${LABEL[st.channel]}?`)) return; await connectionsApi.remove(st.channel); onSaved(); }

  return (
    <div style={{ border: '1px solid #ddd', borderRadius: 10, padding: 16, background: '#fff', width: 320 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b style={{ color: 'var(--navy)' }}>{LABEL[st.channel] ?? st.channel}</b>
        <span style={{ fontSize: 12 }}>{st.configured ? (st.isActive ? '🟢 activo' : '⚪ inactivo') : 'sin configurar (SIM)'}</span>
      </div>
      <div style={{ fontSize: 11, color: st.lastTestOk === false ? '#900' : '#888', marginTop: 4 }}>
        {st.lastTestAt ? (st.lastTestOk ? 'Último test: OK' : `Último test: ${st.lastTestError ?? 'error'}`) : 'Sin probar'}
        {st.configured ? ' · credenciales: sí' : ''}
      </div>
      {fields.map((f) => (
        <div key={f.key} style={{ marginTop: 8 }}>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--navy)' }}>{f.label}{f.optional ? ' (opcional)' : ''}</label>
          <input style={inputStyle} type={f.key.toLowerCase().includes('secret') || f.key.toLowerCase().includes('token') ? 'password' : 'text'}
            value={form[f.key] ?? ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
            placeholder={st.configured ? '•••••• (dejar para reemplazar)' : ''} />
        </div>
      ))}
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, marginTop: 8 }}>
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Activo
      </label>
      {err && <div style={{ color: '#900', fontSize: 12, marginTop: 6 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <Button onClick={() => void save()} disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</Button>
        <Button variant="ghost" onClick={() => void test()}>Probar</Button>
        {st.configured && <Button variant="ghost" onClick={() => void remove()}>Borrar</Button>}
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
        Cargá las credenciales de cada plataforma. Se guardan cifradas. Sin una conexión activa, el canal funciona en modo simulado.
      </p>
      {error && <div style={{ color: '#900', marginBottom: 10 }}>{error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        {list.map((st) => <ChannelCard key={st.channel} st={st} onSaved={() => void load()} />)}
      </div>
    </div>
  );
}
