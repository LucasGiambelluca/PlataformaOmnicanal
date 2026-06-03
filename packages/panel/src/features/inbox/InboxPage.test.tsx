import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InboxPage } from './InboxPage.js';

const post = vi.hoisted(() => vi.fn(() => Promise.resolve({})));
vi.mock('../../lib/ws.js', () => ({ connectWs: () => () => {} }));
vi.mock('../../lib/api.js', () => ({
  api: {
    get: vi.fn((p: string) => {
      if (p === '/conversations') return Promise.resolve([{ id: 'c1', displayName: 'María González', channel: 'whatsapp', materia: 'transito', status: 'abierta_humano', viabilidad: 'alta', assignedAgentId: 'u1', lastMessageAt: new Date().toISOString() }]);
      if (p.endsWith('/messages')) return Promise.resolve([{ id: 'm1', direction: 'inbound', body: 'Hola', type: 'text', createdAt: new Date().toISOString() }]);
      return Promise.resolve([]);
    }),
    post,
  },
  ApiError: class extends Error {},
}));
vi.mock('../../lib/auth.js', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'agente', nombre: 'A' } }) }));

function wrap(ui: React.ReactNode) { return <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>; }

describe('InboxPage', () => {
  beforeEach(() => vi.clearAllMocks());
  it('lista conversaciones de la bandeja', async () => {
    render(wrap(<InboxPage />));
    await waitFor(() => expect(screen.getByText('María González')).toBeInTheDocument());
    expect(screen.getByText(/WhatsApp/i)).toBeInTheDocument();
  });
  it('permite responder en una conversación propia', async () => {
    render(wrap(<InboxPage />));
    await waitFor(() => expect(screen.getByText('María González')).toBeInTheDocument());
    await userEvent.click(screen.getByText('María González'));
    const input = await screen.findByLabelText(/mensaje/i);
    await userEvent.type(input, 'Tu caso es viable');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));
    expect(post).toHaveBeenCalledWith('/conversations/c1/messages', { body: 'Tu caso es viable' });
  });
});
