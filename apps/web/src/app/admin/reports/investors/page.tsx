'use client';
import Link from 'next/link';
import { useState } from 'react';
import { apiUrl, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { defaultRange, type VisitItem } from '@/lib/reports';
import { AdminOnly } from '@/components/admin-only';
import { VisitRange } from '@/components/visit-range';
import { Empty, Loading, PageHead } from '@/components/ui';

interface Row { id: string; displayName: string; email: string; headline: string | null; firms: string[]; events: number; checkedIn: number; meetings: number; ideaRequests: number; averageRating: number | null; last: VisitItem | null; next: VisitItem | null }

const when = (i: VisitItem | null) => i ? `${fmtDateTime(i.at)} · ${i.title}${i.where ? `, ${i.where}` : ''}` : '—';

function Report() {
  const [range, setRange] = useState(defaultRange);
  const qs = new URLSearchParams(range).toString();
  const { data, error } = useApi<{ investors: Row[] }>(`/admin/reports/investors?${qs}`);
  return (
    <div className="stack">
      <div className="between" style={{ alignItems: 'flex-end' }}><VisitRange value={range} onChange={setRange} /><a className="btn secondary small" href={apiUrl(`/admin/reports/investors/export.csv?${qs}`)}>Download CSV</a></div>
      {error ? <Empty>{error.message}</Empty> : !data ? <Loading /> : !data.investors.length ? <Empty>No approved investors yet.</Empty> : (
        <div className="panel list">{data.investors.map((r) => (
          <Link key={r.id} href={`/admin/reports/investors/${r.id}?${qs}`} className="listrow stackrow" style={{ color: 'inherit', textDecoration: 'none' }}>
            <div className="between"><span><b>{r.displayName}</b> <span className="small muted">· {r.firms.join(', ') || r.headline || r.email}</span></span>
              <span className="small">{r.events} event{r.events === 1 ? '' : 's'} ({r.checkedIn} checked in) · {r.meetings} meeting{r.meetings === 1 ? '' : 's'} · {r.ideaRequests} idea request{r.ideaRequests === 1 ? '' : 's'}{r.averageRating != null ? ` · rates ${r.averageRating} ★` : ''}</span></div>
            <p className="small muted" style={{ margin: '4px 0 0' }}>Last: {when(r.last)}</p>
            <p className="small muted" style={{ margin: 0 }}>Next: {when(r.next)}</p>
          </Link>))}</div>)}
    </div>
  );
}

export default function Page() {
  return <><PageHead eyebrow="Admin" title="Investor visits" sub="Where and when each approved investor goes: events they attend and meetings they hold. Every view and download is recorded." /><AdminOnly><Report /></AdminOnly></>;
}
