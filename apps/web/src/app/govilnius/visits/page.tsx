'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useDeferredValue, useState } from 'react';
import { useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { SECTOR_LABEL, SECTORS, STATUS_LABEL, STATUSES, type VisitRow } from '@/lib/visits';
import { useGovCan } from '@/components/providers';
import { VisitPanel } from '@/components/visit-panel';
import { DateRange, VisitGate, VisitStatus } from '@/components/visit-ui';
import { Chips, Empty, ErrorBox, Loading, PageHead } from '@/components/ui';

function Visits() {
  const t = useT();
  const govCan = useGovCan();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const open = params.get('visit');
  const [q, setQ] = useState('');
  const [sectors, setSectors] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const dq = useDeferredValue(q.trim());
  const qs = new URLSearchParams({ ...(dq ? { q: dq } : {}), ...(sectors.length ? { sector: sectors.join(',') } : {}), ...(statuses.length ? { status: statuses.join(',') } : {}) }).toString();
  const { data, error, reload } = useApi<VisitRow[]>(`/govilnius/visits${qs ? `?${qs}` : ''}`);
  const show = useCallback((id: string | null) => router.replace(id ? `${pathname}?visit=${id}` : pathname, { scroll: false }), [router, pathname]);
  const close = useCallback(() => show(null), [show]);
  const sectorLabels = Object.fromEntries(SECTORS.map((s) => [s, t(SECTOR_LABEL[s]!)]));
  const statusLabels = Object.fromEntries(STATUSES.map((s) => [s, t(STATUS_LABEL[s]!)]));
  return (
    <>
      <PageHead eyebrow={t('Visit team')} title={t('Visits')} sub={t('Search, filter and open a visit to work on its agenda, people and approvals.')}
        actions={govCan('visits.create') ? <Link className="btn" href="/govilnius/visits/new">{t('New visit')}</Link> : undefined} />
      <div className="toolbar"><input className="field search" type="search" placeholder={t('Search company, consultant or reference')} aria-label={t('Search company, consultant or reference')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="stack visit-filters">
        <Chips options={SECTORS} value={sectors} onChange={setSectors} labels={sectorLabels} />
        <Chips options={STATUSES} value={statuses} onChange={setStatuses} labels={statusLabels} />
      </div>
      <ErrorBox error={error} />
      {!data ? (!error && <Loading />) : data.length === 0 ? <Empty>{t('No visits match.')}</Empty> : (
        <div className="tablewrap">
          <table className="table visit-table stackable">
            <thead><tr><th>{t('Company')}</th><th>{t('Dates')}</th><th>{t('Sector')}</th><th>{t('Institutions')}</th><th>{t('Status')}</th></tr></thead>
            <tbody>
              {data.map((v) => (
                <tr key={v.id} className={open === v.id ? 'on' : ''} onClick={() => show(v.id)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') show(v.id); }}>
                  <td><b>{v.company}</b><div className="mono">{v.refNo}{v.rfiRef ? ` · ${v.rfiRef}` : ''}</div>{(v.consultant || v.consultantFirm) && <div className="small muted">{[v.consultant, v.consultantFirm].filter(Boolean).join(', ')}</div>}</td>
                  <td data-label={t('Dates')}><DateRange start={v.startDate} end={v.endDate} />{v.location && <div className="small muted">{v.location}</div>}</td>
                  <td data-label={t('Sector')}>{t(SECTOR_LABEL[v.sector] ?? v.sector)}</td>
                  <td data-label={t('Institutions')}>
                    <span className={`badge ${v.institutions.every((i) => i.confirmed) ? 'ok' : 'warn'}`}>{t('{a}/{b} confirmed', { a: v.institutions.filter((i) => i.confirmed).length, b: v.institutions.length })}</span>
                    {v.pendingProposals > 0 && <div><span className="badge warn">{t('{n} proposals', { n: v.pendingProposals })}</span></div>}
                  </td>
                  <td data-label={t('Status')}><VisitStatus status={v.status} />{v.shared && <div><span className="badge ok">{t('Shared')}</span></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <VisitPanel key={open} id={open} onClose={close} onChanged={reload} />}
    </>
  );
}

/** The list of visits; a visit opens in a slide-over panel linked by ?visit=<id>. */
export default function Page() {
  return <VisitGate><Suspense fallback={<Loading />}><Visits /></Suspense></VisitGate>;
}
