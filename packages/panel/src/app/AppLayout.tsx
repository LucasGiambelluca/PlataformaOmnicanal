import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuth } from '../lib/auth.js';
import { can } from '@pys/shared';
import { Button } from '../ui/components.js';

const NAV = [
  { to: '/', label: 'Conversaciones', icon: '💬', end: true },
  { to: '/agenda', label: 'Agenda / Citas', icon: '📅' },
  { to: '/recepcion', label: 'Recepción', icon: '📋' },
  { to: '/legalsurf', label: 'Legal Surf', icon: '📁' },
  { to: '/llamadas', label: 'Llamadas 72hs', icon: '📞' },
  { to: '/metricas', label: 'Métricas', icon: '📊' },
  { to: '/equipo', label: 'Equipo', icon: '⚙️', adminOnly: true },
];

export function AppLayout() {
  const { user, loading, logout } = useAuth();
  const nav = useNavigate();
  useEffect(() => { if (!loading && !user) nav('/login'); }, [loading, user, nav]);
  if (loading || !user) return null;
  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <aside style={{ width: 210, background: 'var(--navy)', color: '#cfd8e3', display: 'flex', flexDirection: 'column', padding: '18px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px 16px', borderBottom: '1px solid #0c2a4a' }}>
          <div style={{ width: 30, height: 30, border: '2px solid var(--gold)', borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--gold)', fontWeight: 900 }}>S</div>
          <div><b style={{ color: '#fff', fontWeight: 900, fontSize: 15 }}>Prats & Simon</b><span style={{ color: 'var(--gold)', fontSize: 9, letterSpacing: 3, display: 'block' }}>ABOGADOS</span></div>
        </div>
        <nav style={{ padding: '14px 10px', display: 'flex', flexDirection: 'column', gap: 3, fontSize: 13, flex: 1 }}>
          {NAV.filter((n) => !n.adminOnly || (user.role === 'admin' && can(user.role, 'users:manage'))).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}
              style={({ isActive }) => ({ padding: '9px 12px', borderRadius: 8, color: isActive ? '#fff' : '#9fb0c4', background: isActive ? 'var(--navy-2)' : 'transparent', boxShadow: isActive ? 'inset 3px 0 0 var(--gold)' : 'none', textDecoration: 'none', display: 'flex', gap: 10 })}>
              <span>{n.icon}</span> {n.label}
            </NavLink>
          ))}
        </nav>
        <div style={{ padding: '0 14px' }}><Button variant="ghost" onClick={() => void logout()}>Salir ({user.nombre})</Button></div>
      </aside>
      <main style={{ flex: 1, background: 'var(--cream)', overflow: 'auto' }}><Outlet /></main>
    </div>
  );
}
