'use client';
import Link from 'next/link';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/format';
import { useFormat, useT } from '@/lib/i18n';
import { AdminOnly } from '@/components/admin-only';
import { useToast } from '@/components/providers';
import { Empty, Loading, PageHead } from '@/components/ui';

interface Report { id: string; reason: string; note: string | null; createdAt: string; message: string | null; reporter?: { displayName: string; email: string }; target?: { id: string; displayName: string; email: string; status: string } }

function Reports() {
  const toast = useToast();
  const t = useT();
  const f = useFormat();
  const dt = (d: string) => `${f.date(d)} · ${f.time(d)}`;
  const { data, reload } = useApi<Report[]>('/admin/user-reports');
  async function act(path: string, json: unknown, done: string) {
    try { await api(path, { method: 'POST', json }); toast(done); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  if (!data) return <Loading />;
  if (!data.length) return <Empty>{t('No open reports.')}</Empty>;
  return (
    <div className="panel list">{data.map((r) => (
      <div key={r.id} className="listrow" style={{ display: 'block' }}>
        <div className="between"><span><b>{r.target?.displayName ?? t('Unknown')}</b> <span className="small muted">· {r.target?.email} · {r.target?.status ? t(label(r.target.status)) : ''}</span></span><span className="badge warn">{t(label(r.reason))}</span></div>
        <p className="small muted" style={{ margin: '4px 0' }}>{t('Reported by {name}', { name: r.reporter?.displayName ?? '' })} · {dt(r.createdAt)}</p>
        {r.note && <p className="small" style={{ margin: '4px 0' }}>“{r.note}”</p>}
        {r.message && <p className="small" style={{ margin: '4px 0', borderLeft: '2px solid var(--line)', paddingLeft: 10 }}>{t('Reported message:')} {r.message}</p>}
        <div className="btnrow">
          {r.target && <Link className="btn small secondary" href={`/people/${r.target.id}`}>{t('Profile')}</Link>}
          {r.target && r.target.status !== 'SUSPENDED' && <button className="btn small danger" onClick={() => act(`/admin/users/${r.target!.id}/status`, { status: 'SUSPENDED' }, t('Account suspended.'))}>{t('Suspend account')}</button>}
          <button className="btn small" onClick={() => act(`/admin/user-reports/${r.id}/resolve`, { outcome: 'RESOLVED' }, t('Marked resolved.'))}>{t('Resolved')}</button>
          <button className="btn small secondary" onClick={() => act(`/admin/user-reports/${r.id}/resolve`, { outcome: 'DISMISSED' }, t('Dismissed.'))}>{t('Dismiss')}</button>
        </div>
      </div>))}</div>
  );
}

export default function Page() { const t = useT(); return <><PageHead eyebrow={t('Admin')} title={t('Reported users')} /><AdminOnly><Reports /></AdminOnly></>; }
