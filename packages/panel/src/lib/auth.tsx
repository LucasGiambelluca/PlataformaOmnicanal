import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { SessionUser } from '@pys/shared';
import { api, ApiError } from './api.js';

interface AuthCtx { user: SessionUser | null; loading: boolean; login: (e: string, p: string) => Promise<void>; logout: () => Promise<void>; }
const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.get<SessionUser>('/auth/me').then(setUser).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);
  async function login(email: string, password: string) {
    const u = await api.post<SessionUser>('/auth/login', { email, password });
    setUser(u);
  }
  async function logout() { await api.post('/auth/logout'); setUser(null); }
  return <Ctx.Provider value={{ user, loading, login, logout }}>{children}</Ctx.Provider>;
}
export function useAuth(): AuthCtx { const c = useContext(Ctx); if (!c) throw new Error('useAuth fuera de provider'); return c; }
export { ApiError };
