'use client';
import { useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { Empty, Loading, PageHead, Status } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';

interface Mail { id: string; type: string; recipient: string; subject: string; bodyText?: string; status: string; attempts: number; lastError: string | null; notBefore: string | null; createdAt: string; sentAt: string | null }
interface Outbox { sent24h: number; budget: number; waiting: number; emails: Mail[] }

function Outbox() {
  const { data } = useApi<Outbox>('/admin/mail');
  if (!data) return <Loading />;
  const held = (m: Mail) => m.status === 'PENDING' && m.notBefore && new Date(m.notBefore) > new Date();
  return (
    <div className="stack">
      <div className="metrics">
        <div className="metric"><span>Sent in 24 hours</span><strong>{data.sent24h} / {data.budget}</strong></div>
        <div className="metric"><span>Waiting for the budget</span><strong>{data.waiting}</strong></div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Sign-in codes may use the whole budget; everyday emails stop at 90% and digests, feedback requests and chat reminders at 60%. Held emails retry hourly.</p>
      {data.emails.length ? data.emails.map((m) => (
        <details key={m.id} className="panel">
          <summary className="between" style={{ cursor: 'pointer' }}>
            <span><b>{m.subject}</b><br /><span className="small muted">to {m.recipient} · {fmtDateTime(m.createdAt)} · {m.type}{m.sentAt ? ` · sent ${fmtDateTime(m.sentAt)}` : ''}</span></span>
            <Status value={held(m) ? 'PENDING' : m.status} text={held(m) ? 'Waiting (daily limit)' : undefined} />
          </summary>
          {m.lastError && <p className="small notice bad" style={{ marginTop: 12 }}>After {m.attempts} attempt{m.attempts === 1 ? '' : 's'}: {m.lastError}</p>}
          {m.bodyText !== undefined && <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, marginTop: 12 }}>{m.bodyText}</pre>}
        </details>)) : <Empty>No emails yet.</Empty>}
    </div>
  );
}

export default function Page() {
  return <><PageHead eyebrow="Admin" title="Email outbox" sub="The last 100 emails, their delivery and the daily sending budget. Email text is shown only in demo mode." /><AdminOnly><Outbox /></AdminOnly></>;
}
