import { createBrowserRouter } from 'react-router-dom';
import { AppLayout } from './AppLayout.js';
import { LoginPage } from '../features/auth/LoginPage.js';
import { InboxPage } from '../features/inbox/InboxPage.js';
import { IntakePage } from '../features/intake/IntakePage.js';
import { TeamPage } from '../features/team/TeamPage.js';
import { StubPage } from '../features/stubs/StubPage.js';
import { FlowBuilderPage } from '../features/flows/FlowBuilderPage.js';
import { ConexionesPage } from '../features/connections/ConexionesPage.js';
import { AgendaPage } from '../features/agenda/AgendaPage.js';

export const router: ReturnType<typeof createBrowserRouter> = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/', element: <AppLayout />, children: [
    { index: true, element: <InboxPage /> },
    { path: 'recepcion', element: <IntakePage /> },
    { path: 'equipo', element: <TeamPage /> },
    { path: 'flujos', element: <FlowBuilderPage /> },
    { path: 'conexiones', element: <ConexionesPage /> },
    { path: 'agenda', element: <AgendaPage /> },
    { path: 'legalsurf', element: <StubPage title="Legal Surf" /> },
    { path: 'llamadas', element: <StubPage title="Llamadas 72hs" /> },
    { path: 'metricas', element: <StubPage title="Métricas" /> },
  ] },
]);
