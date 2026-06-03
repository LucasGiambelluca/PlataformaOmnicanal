import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntakePage } from './IntakePage.js';

const { post } = vi.hoisted(() => ({ post: vi.fn(() => Promise.resolve({ id: 'f1' })) }));
vi.mock('../../lib/api.js', () => ({ api: { post, get: vi.fn(() => Promise.resolve([])) }, ApiError: class extends Error {} }));

function wrap(ui: React.ReactNode) { return <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>; }

describe('IntakePage', () => {
  it('envía la ficha al guardar', async () => {
    render(wrap(<IntakePage />));
    await userEvent.type(screen.getByLabelText(/nombre/i), 'María González');
    await userEvent.click(screen.getByRole('button', { name: /guardar ficha/i }));
    expect(post).toHaveBeenCalledWith('/intake', expect.objectContaining({ nombre: 'María González' }));
  });
});
