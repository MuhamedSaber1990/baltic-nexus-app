'use client';
import Link from 'next/link';
import { useState } from 'react';
import { apiUrl, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { defaultRange, type VisitItem } from '@/lib/reports';
import { AdminOnly } from '@/components/admin-only';
import { VisitRange } from '@/components/visit-range';
import { Empty, Loading, PageHead } from '@/components/ui';

interface Row { id: string; displayName: string; email: string; headline: string | null; firms: string[]; events: number; checkedIn: number; meetings: number; ideaRequests: number; averageRating: number | null; last: VisitItem | null; next: VisitItem | null }

function Report() {
  const [range, setRange] = useState(defaultRange);
  const t = useT();
  const f = useFormat();
  const when = (i: VisitItem | null) => i ? `${f.date(i.at)} · ${f.time(i.at)} · ${i.title}${i.where ? `, ${i.where}` : ''}` : '—';
  const qs = new URLSearchParams(range).toString();
  const { data, error } = useApi<{ investors: Row[] }>(`/admin/reports/investors?${qs}`);
  return (
    <div className="stack">
      <div className="between" style={{ alignItems: 'flex-end' }}><VisitRange value={range} onChange={setRange} /><a className="btn secondary small" href={apiUrl(`/admin/reports/investors/export.csv?${qs}`)}>{t('Download CSV')}</a></div>
      {error ? <Empty>{error.message}</Empty> : !data ? <Loading /> : !data.investors.length ? <Empty>{t('No approved investors yet.')}</Empty> : (
        <div className="panel list">{data.investors.map((r) => (
          <Link key={r.id} href={`/admin/reports/investors/${r.id}?${qs}`} className="listrow stackrow" style={{ color: 'inherit', textDecoration: 'none' }}>
            <div className="between"><span><b>{r.displayName}</b> <span className="small muted">· {r.firms.join(', ') || r.headline || r.email}</span></span>
              <span className="small">{t(r.events === 1 ? '{n} event' : '{n} events', { n: r.events })} ({t('{n} checked in', { n: r.checkedIn })}) · {t(r.meetings === 1 ? '{n} meeting' : '{n} meetings', { n: r.meetings })} · {t(r.ideaRequests === 1 ? '{n} idea request' : '{n} idea requests', { n: r.ideaRequests })}{r.averageRating != null ? ` · ${t('rates {n} ★', { n: f.number(r.averageRating) })}` : ''}</span></div>
            <p className="small muted" style={{ margin: '4px 0 0' }}>{t('Last:')} {when(r.last)}</p>
            <p className="small muted" style={{ margin: 0 }}>{t('Next:')} {when(r.next)}</p>
          </Link>))}</div>)}
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Admin')} title={t('Investor visits')} sub={t('Where and when each approved investor goes: events they attend and meetings they hold. Every view and download is recorded.')} /><AdminOnly><Report /></AdminOnly></>;
}
