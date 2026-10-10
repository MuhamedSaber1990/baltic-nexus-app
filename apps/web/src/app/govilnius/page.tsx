'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { SECTOR_LABEL } from '@/lib/visits';
import { useGovCan } from '@/components/providers';
import { DateRange, VisitGate, VisitStatus } from '@/components/visit-ui';
import { Empty, ErrorBox, Loading, PageHead } from '@/components/ui';

interface Overview {
  counts: { upcoming: number; inProgress: number; awaitingFeedback: number; completedThisYear: number; pendingProposals: number; unconfirmedInstitutions: number; averageNps: number | null; npsVisits: number };
  next: { id: string; refNo: string; company: string; sector: string; status: string; startDate: string; endDate: string; location: string | null; institutions: number; confirmed: number; pendingProposals: number }[];
}

/** Go Vilnius visit manager: the numbers that need attention and the next visits. */
export default function Page() {
  const t = useT();
  const govCan = useGovCan();
  const { data, error } = useApi<Overview>('/govilnius/overview');
  const c = data?.counts;
  return (
    <VisitGate>
      <PageHead eyebrow="Go Vilnius" title={t('Visit manager')} sub={t('Investor and delegation visits to Vilnius, from request to feedback.')}
        actions={govCan('visits.create') ? <Link className="btn" href="/govilnius/visits/new">{t('New visit')}</Link> : undefined} />
      <ErrorBox error={error} />
      {!data || !c ? (!error && <Loading />) : (
        <div className="stack">
          <div className="metrics">
            <div className="metric"><span>{t('Upcoming')}</span><strong>{c.upcoming}</strong></div>
            <div className="metric"><span>{t('In progress')}</span><strong>{c.inProgress}</strong></div>
            <div className="metric"><span>{t('Awaiting feedback')}</span><strong>{c.awaitingFeedback}</strong></div>
            <div className="metric"><span>{t('Completed this year')}</span><strong>{c.completedThisYear}</strong></div>
            <div className="metric"><span>{t('Pending proposals')}</span><strong>{c.pendingProposals}</strong></div>
            <div className="metric"><span>{t('Unconfirmed institutions')}</span><strong>{c.unconfirmedInstitutions}</strong></div>
            {govCan('visits.viewAll') && <div className="metric"><span>{t('Average NPS')}</span><strong>{c.averageNps ?? '—'}</strong>{c.npsVisits > 0 && <div className="small muted">{t('{n} visits rated', { n: c.npsVisits })}</div>}</div>}
          </div>
          <div className="panel">
            <div className="between"><h2 className="sectiontitle">{t('Next visits')}</h2><Link className="textbtn" href="/govilnius/visits">{t('All visits')} →</Link></div>
            {data.next.length === 0 ? <Empty>{t('No visits coming up.')}</Empty> : (
              <div className="list">
                {data.next.map((v) => (
                  <Link key={v.id} href={`/govilnius/visits?visit=${v.id}`} className="listrow visit-rowlink">
                    <div>
                      <b>{v.company}</b> <span className="mono">{v.refNo}</span>
                      <div className="small muted"><DateRange start={v.startDate} end={v.endDate} />{v.location ? ` · ${v.location}` : ''} · {t(SECTOR_LABEL[v.sector] ?? v.sector)}</div>
                    </div>
                    <div className="row">
                      {v.pendingProposals > 0 && <span className="badge warn">{t('{n} proposals', { n: v.pendingProposals })}</span>}
                      <span className={`badge ${v.confirmed === v.institutions ? 'ok' : 'warn'}`}>{t('{a}/{b} confirmed', { a: v.confirmed, b: v.institutions })}</span>
                      <VisitStatus status={v.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </VisitGate>
  );
}
