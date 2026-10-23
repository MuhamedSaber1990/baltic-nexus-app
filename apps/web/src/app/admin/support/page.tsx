'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { useToast } from '@/components/providers';
import { Empty, ErrorBox, Loading, PageHead, Status } from '@/components/ui';
import { useFormat, useT } from '@/lib/i18n';

interface Ticket { id: string; email: string; subject: string; body: string; status: 'NEW' | 'OPEN' | 'RESOLVED'; adminNote: string | null; createdAt: string; resolvedAt: string | null; conversationId: string | null; user: { displayName: string; accountType: string } | null }
interface Detail extends Ticket { conversation: { messages: { role: 'USER' | 'ASSISTANT'; content: string; createdAt: string; rating: number | null }[] } | null }

function TicketView({ id, onChange }: { id: string; onChange: () => void }) {
  const { data, error, reload } = useApi<Detail>(`/admin/support/tickets/${id}`);
  const t = useT();
  const f = useFormat();
  const toast = useToast();
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  async function save(body: { status?: string; reply?: string }) {
    setBusy(true);
    try { await api(`/admin/support/tickets/${id}`, { method: 'PATCH', json: body }); toast(body.reply ? t('Reply emailed to {email}.', { email: data!.email }) : t('Saved.')); setReply(''); reload(); onChange(); }
    finally { setBusy(false); }
  }
  return (
    <div className="stack" style={{ marginTop: 14 }}>
      <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{data.body}</p>
      {data.conversation && (
        <details className="sidebox">
          <summary className="small" style={{ cursor: 'pointer' }}>{t('Assistant conversation ({n} messages)', { n: data.conversation.messages.length })}</summary>
          <div className="stack" style={{ gap: 8, marginTop: 10 }}>
            {data.conversation.messages.map((m, i) => <p key={i} className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}><b>{m.role === 'USER' ? t('Person') : t('Assistant')}</b> · {f.time(m.createdAt)}{m.rating === -1 ? ' · 👎' : m.rating === 1 ? ' · 👍' : ''}<br />{m.content}</p>)}
          </div>
        </details>
      )}
      <textarea className="field" rows={4} placeholder={t('Write a reply; it is emailed to {email}', { email: data.email })} aria-label={t('Reply')} value={reply} onChange={(e) => setReply(e.target.value)} />
      <div className="row">
        <button className="btn small" disabled={busy || !reply.trim()} onClick={() => save({ reply })}>{t('Send reply')}</button>
        <button className="btn small secondary" disabled={busy || !reply.trim()} onClick={() => save({ reply, status: 'RESOLVED' })}>{t('Reply and resolve')}</button>
        {data.status !== 'RESOLVED' ? <button className="btn small secondary" disabled={busy} onClick={() => save({ status: 'RESOLVED' })}>{t('Mark resolved')}</button>
          : <button className="btn small secondary" disabled={busy} onClick={() => save({ status: 'OPEN' })}>{t('Reopen')}</button>}
      </div>
    </div>
  );
}

function Tickets() {
  const [status, setStatus] = useState('');
  const { data, reload } = useApi<Ticket[]>(`/admin/support/tickets${status ? `?status=${status}` : ''}`);
  const t = useT();
  const f = useFormat();
  return (
    <div className="stack">
      <div className="toolbar" style={{ marginBottom: 0 }}>
        {['', 'NEW', 'OPEN', 'RESOLVED'].map((s) => <button key={s} type="button" className={`chip ${status === s ? 'on' : ''}`} onClick={() => setStatus(s)}>{s ? t(s === 'NEW' ? 'New' : s === 'OPEN' ? 'Open' : 'Resolved') : t('All')}</button>)}
      </div>
      {!data ? <Loading /> : data.length ? data.map((x) => (
        <details key={x.id} className="panel">
          <summary className="between" style={{ cursor: 'pointer' }}>
            <span><b>{x.subject}</b><br /><span className="small muted">{x.user ? `${x.user.displayName} · ` : `${t('Visitor')} · `}{x.email} · {f.date(x.createdAt)} {f.time(x.createdAt)} · {x.id.slice(0, 8).toUpperCase()}{x.conversationId ? ` · ${t('from the assistant')}` : ''}</span></span>
            <Status value={x.status === 'NEW' ? 'PENDING' : x.status === 'OPEN' ? 'IN_PROGRESS' : 'ACCEPTED'} text={t(x.status === 'NEW' ? 'New' : x.status === 'OPEN' ? 'Open' : 'Resolved')} />
          </summary>
          <TicketView id={x.id} onChange={reload} />
        </details>)) : <Empty>{t('No support tickets.')}</Empty>}
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Admin')} title={t('Support tickets')} sub={t('Questions people sent to the team from the assistant or the support form. Replies are emailed to them.')} /><AdminOnly><Tickets /></AdminOnly></>;
}
