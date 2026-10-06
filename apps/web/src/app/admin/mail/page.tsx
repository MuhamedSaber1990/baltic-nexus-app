'use client';
import { useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { Empty, PageHead, Status } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';

interface Mail { id: string; type: string; recipient: string; subject: string; bodyText: string; status: string; createdAt: string }
function Outbox() {
  const { data } = useApi<Mail[]>('/dev/mail');
  return data?.length ? <div className="stack">{data.map((m) => (
    <details key={m.id} className="panel"><summary className="between" style={{ cursor: 'pointer' }}><span><b>{m.subject}</b><br /><span className="small muted">to {m.recipient} · {fmtDateTime(m.createdAt)} · {m.type}</span></span><Status value={m.status} /></summary>
      <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, marginTop: 12 }}>{m.bodyText}</pre></details>))}</div> : <Empty>No emails yet.</Empty>;
}
export default function Page() {
  return <><PageHead eyebrow="Admin · demo mode" title="Email outbox" sub="Every email the platform sends. With Docker running, Mailpit also shows them at localhost:8025." /><AdminOnly><Outbox /></AdminOnly></>;
}
