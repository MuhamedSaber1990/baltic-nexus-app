'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';

export type AccountType = 'GENERAL' | 'INVESTOR' | 'BUSINESS' | 'STARTUP' | 'ENTREPRENEUR';
export interface Me {
  user: { id: string; email: string; displayName: string; platformRole: 'USER' | 'ADMIN'; emailVerified: boolean; accountType: AccountType; onboarded: boolean; hasPassword: boolean } | null;
  role?: AccountType | 'ADMIN' | 'VISITOR';
  capabilities?: string[];
  application?: { requestedType: AccountType; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'; createdAt: string; decisionNote: string | null } | null;
  canSetPasswordWithoutCurrent?: boolean;
  pages?: { id: string; slug: string; name: string; kind: string; role: 'ADMIN' | 'MEMBER' }[];
  workspaces?: { startups: { id: string; companyName: string; visibilityStatus: string }[]; investorFirm: { id: string; name: string; role: string } | null; admin: boolean };
}

const SessionCtx = createContext<{ me: Me | undefined; refresh: () => Promise<void> }>({ me: undefined, refresh: async () => {} });
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'error') => void>(() => {});

export function Providers({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me>();
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'error' } | null>(null);
  const refresh = useCallback(async () => { try { setMe(await api<Me>('/auth/me')); } catch { setMe({ user: null }); } }, []);
  useEffect(() => { api<Me>('/auth/me').then(setMe, () => setMe({ user: null })); }, []);
  const show = useCallback((msg: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ msg, kind }); setTimeout(() => setToast((t) => (t?.msg === msg ? null : t)), 3500);
  }, []);
  return (
    <SessionCtx.Provider value={{ me, refresh }}>
      <ToastCtx.Provider value={show}>
        {children}
        {toast && <div className={`toast ${toast.kind === 'error' ? 'error' : ''}`} role="status">{toast.msg}</div>}
      </ToastCtx.Provider>
    </SessionCtx.Provider>
  );
}

export const useSession = () => useContext(SessionCtx);
/** True when the signed-in user's role includes the action (see the API's permission map). */
export const useCan = () => { const { me } = useContext(SessionCtx); return (action: string) => !!me?.capabilities?.includes(action); };
export const useToast = () => useContext(ToastCtx);
