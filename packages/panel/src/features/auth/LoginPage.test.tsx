import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from './LoginPage.js';

vi.mock('../../lib/auth.js', () => ({ useAuth: () => ({ login: vi.fn().mockResolvedValue(undefined), user: null, loading: false }) }));

describe('LoginPage', () => {
  it('muestra el formulario de login', () => {
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/contraseña/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ingresar/i })).toBeInTheDocument();
  });
});
