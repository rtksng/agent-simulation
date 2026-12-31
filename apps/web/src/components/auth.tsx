'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { Button, ErrorNote, inputClass } from './ui';

type Role = 'admin' | 'spectator';
const AuthContext = createContext<{ role: Role; refresh: () => void; setRole: (r: Role) => void }>({ role: 'spectator', refresh: () => undefined, setRole: () => undefined });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role>('spectator');
  const refresh = useCallback(() => {
    api.me().then((m) => setRole(m.role)).catch(() => setRole('spectator'));
  }, []);
  useEffect(refresh, [refresh]);
  return <AuthContext.Provider value={{ role, refresh, setRole }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

export function LoginControl() {
  const { role, setRole } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  if (role === 'admin')
    return (
      <Button tone="ghost" onClick={() => api.logout().finally(() => setRole('spectator'))} title="Sign out of the administrator session">
        Admin · sign out
      </Button>
    );
  return (
    <div className="relative">
      <Button tone="amber" onClick={() => setOpen((o) => !o)}>
        Admin sign in
      </Button>
      {open && (
        <form
          className="pixel-panel absolute right-0 top-11 z-50 flex w-64 flex-col gap-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            api
              .login(password)
              .then(() => {
                setRole('admin');
                setOpen(false);
                setPassword('');
              })
              .catch(setError);
          }}
        >
          <label className="text-xs uppercase tracking-wider text-sand" htmlFor="admin-password">
            Administrator password
          </label>
          <input id="admin-password" type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          <ErrorNote error={error} />
          <Button tone="primary" type="submit">
            Sign in
          </Button>
        </form>
      )}
    </div>
  );
}

export function AdminOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return useAuth().role === 'admin' ? <>{children}</> : <>{fallback}</>;
}
