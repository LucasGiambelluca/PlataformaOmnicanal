import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth.js';
import { Button } from '../../ui/components.js';
import marca from '../../assets/marca-principal.svg';

export function LoginPage() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try { await login(email, password); nav('/'); } catch { setErr('Credenciales inválidas'); }
  }
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--navy)', padding: 16 }}>
      <form onSubmit={submit} style={{ background: '#fff', padding: 'clamp(22px, 6vw, 32px)', borderRadius: 14, width: '100%', maxWidth: 340, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <img src={marca} alt="Prats & Simon Abogados" style={{ width: 220, alignSelf: 'center', marginBottom: 6 }} />
        <label style={{ fontSize: 12, fontWeight: 700 }}>Email
          <input aria-label="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required style={inp} /></label>
        <label style={{ fontSize: 12, fontWeight: 700 }}>Contraseña
          <input aria-label="contraseña" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required style={inp} /></label>
        {err && <div style={{ color: '#c0392b', fontSize: 12 }}>{err}</div>}
        <Button variant="gold" type="submit">Ingresar</Button>
      </form>
    </div>
  );
}
const inp: React.CSSProperties = { width: '100%', marginTop: 4, padding: '9px 11px', border: '1px solid #d8dde4', borderRadius: 8, fontSize: 14 };
