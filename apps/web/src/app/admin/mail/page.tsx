'use client';
import { useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { Empty, Loading, PageHead, Status } from '@/components/ui';
import { useFormat, useT } from '@/lib/i18n';

interface Mail { id: string; type: string; recipient: string; subject: string; bodyText?: string; status: string; attempts: number; lastError: string | null; notBefore: string | null; createdAt: string; sentAt: string | null }
interface Outbox { sent24h: number; budget: number; waiting: number; emails: Mail[] }

function Outbox() {
  const { data } = useApi<Outbox>('/admin/mail');
  const t = useT();
  const f = useFormat();
  const dt = (d: string) => `${f.date(d)} · ${f.time(d)}`;
  if (!data) return <Loading />;
  const held = (m: Mail) => m.status === 'PENDING' && m.notBefore && new Date(m.notBefore) > new Date();
  return (
    <div className="stack">
      <div className="metrics">
        <div className="metric"><span>{t('Sent in 24 hours')}</span><strong>{data.sent24h} / {data.budget}</strong></div>
        <div className="metric"><span>{t('Waiting for the budget')}</span><strong>{data.waiting}</strong></div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>{t('Sign-in codes may use the whole budget; everyday emails stop at 90% and digests, feedback requests and chat reminders at 60%. Held emails retry hourly.')}</p>
      {data.emails.length ? data.emails.map((m) => (
        <details key={m.id} className="panel">
          <summary className="between" style={{ cursor: 'pointer' }}>
            <span><b>{m.subject}</b><br /><span className="small muted">{t('to {email}', { email: m.recipient })} · {dt(m.createdAt)} · {m.type}{m.sentAt ? ` · ${t('sent {date}', { date: dt(m.sentAt) })}` : ''}</span></span>
            <Status value={held(m) ? 'PENDING' : m.status} text={held(m) ? t('Waiting (daily limit)') : undefined} />
          </summary>
          {m.lastError && <p className="small notice bad" style={{ marginTop: 12 }}>{t(m.attempts === 1 ? 'After {n} attempt:' : 'After {n} attempts:', { n: m.attempts })} {m.lastError}</p>}
          {m.bodyText !== undefined && <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, marginTop: 12 }}>{m.bodyText}</pre>}
        </details>)) : <Empty>{t('No emails yet.')}</Empty>}
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Admin')} title={t('Email outbox')} sub={t('The last 100 emails, their delivery and the daily sending budget. Email text is shown only in demo mode.')} /><AdminOnly><Outbox /></AdminOnly></>;
}
