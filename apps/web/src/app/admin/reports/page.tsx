'use client';
import Link from 'next/link';
import { api, useApi } from '@/lib/api';
import { fmtDateTime, label } from '@/lib/format';
import { AdminOnly } from '@/components/admin-only';
import { useToast } from '@/components/providers';
import { Empty, Loading, PageHead } from '@/components/ui';

interface Report { id: string; reason: string; note: string | null; createdAt: string; message: string | null; reporter?: { displayName: string; email: string }; target?: { id: string; displayName: string; email: string; status: string } }

function Reports() {
  const toast = useToast();
  const { data, reload } = useApi<Report[]>('/admin/user-reports');
  async function act(path: string, json: unknown, done: string) {
    try { await api(path, { method: 'POST', json }); toast(done); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  if (!data) return <Loading />;
  if (!data.length) return <Empty>No open reports.</Empty>;
  return (
    <div className="panel list">{data.map((r) => (
      <div key={r.id} className="listrow" style={{ display: 'block' }}>
        <div className="between"><span><b>{r.target?.displayName ?? 'Unknown'}</b> <span className="small muted">· {r.target?.email} · {label(r.target?.status ?? '')}</span></span><span className="badge warn">{label(r.reason)}</span></div>
        <p className="small muted" style={{ margin: '4px 0' }}>Reported by {r.reporter?.displayName} · {fmtDateTime(r.createdAt)}</p>
        {r.note && <p className="small" style={{ margin: '4px 0' }}>“{r.note}”</p>}
        {r.message && <p className="small" style={{ margin: '4px 0', borderLeft: '2px solid var(--line)', paddingLeft: 10 }}>Reported message: {r.message}</p>}
        <div className="btnrow">
          {r.target && <Link className="btn small secondary" href={`/people/${r.target.id}`}>Profile</Link>}
          {r.target && r.target.status !== 'SUSPENDED' && <button className="btn small danger" onClick={() => act(`/admin/users/${r.target!.id}/status`, { status: 'SUSPENDED' }, 'Account suspended.')}>Suspend account</button>}
          <button className="btn small" onClick={() => act(`/admin/user-reports/${r.id}/resolve`, { outcome: 'RESOLVED' }, 'Marked resolved.')}>Resolved</button>
          <button className="btn small secondary" onClick={() => act(`/admin/user-reports/${r.id}/resolve`, { outcome: 'DISMISSED' }, 'Dismissed.')}>Dismiss</button>
        </div>
      </div>))}</div>
  );
}

export default function Page() { return <><PageHead eyebrow="Admin" title="Reported users" /><AdminOnly><Reports /></AdminOnly></>; }
