'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { dayNum, label, monthShort } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useSession } from './providers';

export function PageHead({ eyebrow, title, sub, actions }: { eyebrow?: string; title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="pagehead">
      <div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{sub && <p className="sub">{sub}</p>}</div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

const TONE: Record<string, string> = {
  PUBLISHED: 'ok', APPROVED: 'ok', CONFIRMED: 'ok', ACCEPTED: 'ok', ACTIVE: 'ok', CLOSED: 'ok', SENT: 'info', COMPLETED: 'info',
  PENDING_REVIEW: 'warn', CANDIDATE: 'warn', CHANGE_REQUESTED: 'warn', PENDING: 'warn', PLANNING: 'warn', INTAKE: 'info', HELD: 'warn', INVITED: 'info',
  REJECTED: 'bad', DECLINED: 'bad', CANCELLED: 'bad', EXPIRED: 'bad', REVOKED: 'bad', PAUSED: '', PROPOSED: '', DRAFT: '', IN_PROGRESS: 'info', CLOSED_BY_STARTUP: '',
};
export function Status({ value, text }: { value: string; text?: string }) {
  const t = useT();
  return <span className={`badge ${TONE[value] ?? ''}`}>{text ?? t(label(value))}</span>;
}

export function DateBox({ date }: { date: string | Date }) {
  return <div className="datebox"><small>{monthShort(date)}</small><b>{dayNum(date)}</b></div>;
}

export function Chips({ options, value, onChange, labels }: { options: readonly string[]; value: string[]; onChange: (v: string[]) => void; labels?: Record<string, string> }) {
  return (
    <div className="chips">
      {options.map((o) => {
        const on = value.includes(o);
        return <button type="button" key={o} className={`chip ${on ? 'on' : ''}`} aria-pressed={on}
          onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}>{on ? '✓ ' : ''}{labels?.[o] ?? o}</button>;
      })}
    </div>
  );
}

export function Stars({ value, onChange }: { value: number; onChange?: (v: number) => void }) {
  const t = useT();
  return (
    <span className="stars">
      {[1, 2, 3, 4, 5].map((r) => (
        <button type="button" key={r} className={r <= value ? 'on' : ''} aria-label={t('{n} stars', { n: r })} disabled={!onChange} onClick={() => onChange?.(r)}>★</button>
      ))}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }
export function Loading() { const t = useT(); return <div className="empty">{t('Loading…')}</div>; }
export function ErrorBox({ error }: { error?: { message: string } }) { return error ? <div className="notice bad">{error.message}</div> : null; }

/** Shows a sign-in prompt instead of the page when nobody is signed in. */
export function SignedIn({ children, what = 'this page' }: { children: ReactNode; what?: string }) {
  const { me } = useSession();
  const t = useT();
  if (!me) return <Loading />;
  if (!me.user) return <Empty>{t('Sign in to see {what}.', { what: t(what) })} <Link href={`/login?returnTo=${typeof window !== 'undefined' ? encodeURIComponent(location.pathname) : '/'}`}>{t('Sign in')}</Link></Empty>;
  return <>{children}</>;
}

export function Field({ label: l, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label style={{ display: 'block' }}><span className="formlabel">{l}</span>{children}{hint && <span className="small muted">{hint}</span>}</label>;
}
