'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, apiUrl, LOAD_FAILED } from '@/lib/api';
import { LocaleProvider, useT, type Locale } from '@/lib/i18n';

export type AccountType = 'GENERAL' | 'INVESTOR' | 'BUSINESS' | 'STARTUP' | 'ENTREPRENEUR';
export interface Me {
  user: { id: string; email: string; displayName: string; platformRole: 'USER' | 'ADMIN'; emailVerified: boolean; accountType: AccountType; onboarded: boolean; hasPassword: boolean } | null;
  role?: AccountType | 'ADMIN' | 'VISITOR';
  capabilities?: string[];
  application?: { requestedType: AccountType; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'; createdAt: string; decisionNote: string | null } | null;
  canSetPasswordWithoutCurrent?: boolean;
  pages?: { id: string; slug: string; name: string; kind: string; role: 'ADMIN' | 'MEMBER' }[];
  unread?: { messages: number; notifications: number };
  workspaces?: { admin: boolean };
  locale?: Locale;
  gov?: { level: 'LEAD' | 'MEMBER' | 'PARTNER' | 'REGIONAL' | 'IT_ADMIN'; orgId: string | null; capabilities: string[] } | null;
}

const SessionCtx = createContext<{ me: Me | undefined; refresh: () => Promise<void> }>({ me: undefined, refresh: async () => {} });
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'error') => void>(() => {});

export function Providers({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me>();
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'error' } | null>(null);
  const refresh = useCallback(async () => { try { setMe(await api<Me>('/auth/me')); } catch { setMe({ user: null }); } }, []);
  useEffect(() => { api<Me>('/auth/me').then(setMe, () => setMe({ user: null })); }, []);
  const userId = me?.user?.id;
  // One live connection per tab. Events only say that something changed; pages refetch what they show.
  useEffect(() => {
    if (!userId || typeof EventSource === 'undefined') return;
    const es = new EventSource(apiUrl('/realtime/stream'), { withCredentials: true });
    const relay = (type: string) => (ev: MessageEvent) => {
      window.dispatchEvent(new CustomEvent('bn:live', { detail: { type, ...JSON.parse(ev.data || '{}') } }));
      if (type !== 'ping') void refresh();
    };
    for (const t of ['message', 'read', 'notification', 'connection', 'meeting']) es.addEventListener(t, relay(t));
    return () => es.close();
  }, [userId, refresh]);
  const show = useCallback((msg: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ msg, kind }); setTimeout(() => setToast((t) => (t?.msg === msg ? null : t)), 3500);
  }, []);
  return (
    <SessionCtx.Provider value={{ me, refresh }}>
      <LocaleProvider accountLocale={me?.locale} onChange={(l) => { if (me?.user) void api('/me/locale', { method: 'POST', json: { locale: l } }).catch(() => {}); }}>
        <ToastCtx.Provider value={show}>
          <LoadFailedToast show={show} />
          {children}
          {toast && <div className={`toast ${toast.kind === 'error' ? 'error' : ''}`} role="status">{toast.msg}</div>}
        </ToastCtx.Provider>
      </LocaleProvider>
    </SessionCtx.Provider>
  );
}

export const useSession = () => useContext(SessionCtx);

/** Calls fn whenever a live event of one of these types arrives (new message, notification, ...). */
export function useLive(types: string[], fn: (e: { type: string; conversationId?: string }) => void) {
  const key = types.join(',');
  useEffect(() => {
    const h = (ev: Event) => { const d = (ev as CustomEvent).detail; if (key.split(',').includes(d.type)) fn(d); };
    window.addEventListener('bn:live', h);
    return () => window.removeEventListener('bn:live', h);
  }, [key, fn]);
}
/** True when the signed-in user's role includes the action (see the API's permission map). */
export const useCan = () => { const { me } = useContext(SessionCtx); return (action: string) => !!me?.capabilities?.includes(action); };
export const useToast = () => useContext(ToastCtx);

/** What the signed-in person may do in the visit manager. */
export function useGovCan() {
  const { me } = useSession();
  const caps = me?.gov?.capabilities;
  return useCallback((action: string) => !!caps?.includes(action), [caps]);
}

/** One toast for any data load that failed on the server or the network (see useApi). */
function LoadFailedToast({ show }: { show: (msg: string, kind?: 'ok' | 'error') => void }) {
  const t = useT();
  useEffect(() => {
    const onFail = () => show(t('Something could not be loaded. Check your connection and reload the page.'), 'error');
    window.addEventListener(LOAD_FAILED, onFail);
    return () => window.removeEventListener(LOAD_FAILED, onFail);
  }, [show, t]);
  return null;
}
