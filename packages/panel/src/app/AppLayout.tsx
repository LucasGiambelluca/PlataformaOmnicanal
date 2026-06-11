import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { MessageSquare, Calendar, ClipboardList, FolderOpen, Phone, BarChart3, Users, Workflow, Plug, Menu, X, type LucideIcon } from 'lucide-react';
import { useAuth } from '../lib/auth.js';
import { useIsMobile } from '../lib/useMediaQuery.js';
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
  { to: '/flujos', label: 'Flujos', icon: Workflow, adminOnly: true },
  { to: '/conexiones', label: 'Conexiones', icon: Plug, adminOnly: true },
  { to: '/equipo', label: 'Equipo', icon: Users, adminOnly: true },
];

export function AppLayout() {
  const { user, loading, logout } = useAuth();
  const nav = useNavigate();
  const isMobile = useIsMobile();
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => { if (!loading && !user) nav('/login'); }, [loading, user, nav]);
  if (loading || !user) return null;

  const items = NAV.filter((n) => !n.adminOnly || (user.role === 'admin' && can(user.role, 'users:manage')));

  const sidebar = (
    <aside style={{ width: 210, background: 'var(--navy)', color: '#cfd8e3', display: 'flex', flexDirection: 'column', padding: '18px 0', height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '0 18px 16px', borderBottom: '1px solid #0c2a4a' }}>
        <img src={isotipo} alt="Prats & Simon" style={{ height: 44, width: 'auto', display: 'block' }} />
        <div><b style={{ color: '#fff', fontWeight: 900, fontSize: 15 }}>Prats &amp; Simon</b><span style={{ color: 'var(--gold)', fontSize: 9, letterSpacing: 3, display: 'block' }}>ABOGADOS</span></div>
      </div>
      <nav style={{ padding: '14px 10px', display: 'flex', flexDirection: 'column', gap: 3, fontSize: 13, flex: 1 }}>
        {items.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setDrawerOpen(false)}
            style={({ isActive }) => ({ padding: '9px 12px', borderRadius: 8, color: isActive ? '#fff' : '#9fb0c4', background: isActive ? 'var(--navy-2)' : 'transparent', boxShadow: isActive ? 'inset 3px 0 0 var(--gold)' : 'none', textDecoration: 'none', display: 'flex', gap: 11, alignItems: 'center' })}>
            <n.icon size={17} strokeWidth={1.75} /> {n.label}
          </NavLink>
        ))}
      </nav>
      <div style={{ padding: '0 14px' }}><Button variant="ghost" onClick={() => void logout()}>Salir ({user.nombre})</Button></div>
    </aside>
  );

  if (isMobile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 14px', height: 54, background: 'var(--navy)', color: '#fff', flex: '0 0 54px' }}>
          <button aria-label="Abrir menú" onClick={() => setDrawerOpen(true)} style={{ background: 'transparent', border: 'none', color: '#fff', display: 'flex', padding: 4 }}>
            <Menu size={24} />
          </button>
          <img src={isotipo} alt="Prats & Simon" style={{ height: 30, width: 'auto' }} />
          <b style={{ fontWeight: 900, fontSize: 15 }}>Prats &amp; Simon</b>
        </header>
        <main style={{ flex: 1, background: 'var(--cream)', overflow: 'auto' }}><Outlet /></main>
        {drawerOpen && (
          <>
            <div onClick={() => setDrawerOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 40 }} />
            <div style={{ position: 'fixed', top: 0, left: 0, height: '100%', zIndex: 50, boxShadow: '2px 0 16px rgba(0,0,0,0.3)' }}>
              <button aria-label="Cerrar menú" onClick={() => setDrawerOpen(false)} style={{ position: 'absolute', top: 14, right: -44, background: 'var(--navy)', border: 'none', color: '#fff', borderRadius: 8, padding: 8, display: 'flex' }}>
                <X size={20} />
              </button>
              {sidebar}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      {sidebar}
      <main style={{ flex: 1, background: 'var(--cream)', overflow: 'auto' }}><Outlet /></main>
    </div>
  );
}
