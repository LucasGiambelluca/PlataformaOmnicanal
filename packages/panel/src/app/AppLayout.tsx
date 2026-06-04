import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { MessageSquare, Calendar, ClipboardList, FolderOpen, Phone, BarChart3, Users, type LucideIcon } from 'lucide-react';
import { useAuth } from '../lib/auth.js';
import { can } from '@pys/shared';
import { Button } from '../ui/components.js';
import isotipo from '../assets/isotipo.svg';

interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean; adminOnly?: boolean }
const NAV: NavItem[] = [
  { to: '/', label: 'Conversaciones', icon: MessageSquare, end: true },
  { to: '/agenda', label: 'Agenda / Citas', icon: Calendar },
  { to: '/recepcion', label: 'Recepción', icon: ClipboardList },
  { to: '/legalsurf', label: 'Legal Surf', icon: FolderOpen },
  { to: '/llamadas', label: 'Llamadas 72hs', icon: Phone },
  { to: '/metricas', label: 'Métricas', icon: BarChart3 },
  { to: '/equipo', label: 'Equipo', icon: Users, adminOnly: true },
];

export function AppLayout() {
  const { user, loading, logout } = useAuth();
  const nav = useNavigate();
  useEffect(() => { if (!loading && !user) nav('/login'); }, [loading, user, nav]);
  if (loading || !user) return null;
  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <aside style={{ width: 210, background: 'var(--navy)', color: '#cfd8e3', display: 'flex', flexDirection: 'column', padding: '18px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '0 18px 16px', borderBottom: '1px solid #0c2a4a' }}>
          <img src={isotipo} alt="Prats & Simon" style={{ height: 44, width: 'auto', display: 'block' }} />
          <div><b style={{ color: '#fff', fontWeight: 900, fontSize: 15 }}>Prats &amp; Simon</b><span style={{ color: 'var(--gold)', fontSize: 9, letterSpacing: 3, display: 'block' }}>ABOGADOS</span></div>
        </div>
        <nav style={{ padding: '14px 10px', display: 'flex', flexDirection: 'column', gap: 3, fontSize: 13, flex: 1 }}>
          {NAV.filter((n) => !n.adminOnly || (user.role === 'admin' && can(user.role, 'users:manage'))).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}
              style={({ isActive }) => ({ padding: '9px 12px', borderRadius: 8, color: isActive ? '#fff' : '#9fb0c4', background: isActive ? 'var(--navy-2)' : 'transparent', boxShadow: isActive ? 'inset 3px 0 0 var(--gold)' : 'none', textDecoration: 'none', display: 'flex', gap: 11, alignItems: 'center' })}>
              <n.icon size={17} strokeWidth={1.75} /> {n.label}
            </NavLink>
          ))}
        </nav>
        <div style={{ padding: '0 14px' }}><Button variant="ghost" onClick={() => void logout()}>Salir ({user.nombre})</Button></div>
      </aside>
      <main style={{ flex: 1, background: 'var(--cream)', overflow: 'auto' }}><Outlet /></main>
    </div>
  );
}
