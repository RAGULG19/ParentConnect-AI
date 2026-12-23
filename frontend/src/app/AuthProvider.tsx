import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut as firebaseSignOut } from 'firebase/auth';
import { auth } from '../lib/firebaseAuth';

type Role = 'parent' | 'teacher' | 'admin';
type AuthState = { user: User | null; role: Role | null; loading: boolean; signIn: (email: string, password: string) => Promise<void>; signOut: () => Promise<void> };
const Context = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!auth) { setLoading(false); return; }
    return onAuthStateChanged(auth, current => {
      setUser(current);
      if (!current) { setRole(null); setLoading(false); return; }
      void current.getIdTokenResult().then(result => {
        const claim = String(result.claims.role || '').toLowerCase();
        setRole(['parent', 'teacher', 'admin'].includes(claim) ? claim as Role : null);
      }).catch(() => setRole(null)).finally(() => setLoading(false));
    });
  }, []);
  const value = useMemo<AuthState>(() => ({
    user, role, loading,
    signIn: async (email, password) => { if (!auth) throw new Error('Firebase settings are missing. Configure frontend/.env.local.'); await signInWithEmailAndPassword(auth, email, password); },
    signOut: async () => { if (auth) await firebaseSignOut(auth); },
  }), [user, role, loading]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useAuth() { const value = useContext(Context); if (!value) throw new Error('AuthProvider is missing'); return value; }
