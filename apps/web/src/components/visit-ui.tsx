'use client';
import { useCallback, useState, type ReactNode } from 'react';
import { useFormat, useT } from '@/lib/i18n';
import { asDate, STATUS_LABEL, STATUS_TONE } from '@/lib/visits';
import { useSession, useToast } from './providers';
import { Empty, Loading, SignedIn } from './ui';

/** Shows the page only to people with a level in the visit manager. */
export function VisitGate({ children }: { children: ReactNode }) {
  const t = useT();
  const { me } = useSession();
  return (
    <SignedIn what={t('the visit manager')}>
      {!me ? <Loading /> : !me.gov ? <Empty>{t('This area is for the visit team and partner institution staff.')}</Empty> : children}
    </SignedIn>
  );
}

export function VisitStatus({ status }: { status: string }) {
  const t = useT();
  return <span className={`badge ${STATUS_TONE[status] ?? ''}`}>{t(STATUS_LABEL[status] ?? status)}</span>;
}

export function DateRange({ start, end }: { start: string; end: string }) {
  const f = useFormat();
  const s = f.date(asDate(start), { day: 'numeric', month: 'short' });
  const e = f.date(asDate(end), { day: 'numeric', month: 'short', year: 'numeric' });
  return <span className="mono visit-dates">{start === end ? e : `${s} – ${e}`}</span>;
}

/** Runs a change against the API with a busy flag, a toast on success or error, and a reload afterwards. */
export function useRun(reload: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast(ok); reload(); return true; } catch (e) { toast((e as Error).message, 'error'); return false; } finally { setBusy(false); }
  }, [reload, toast]);
  return { run, busy };
}
