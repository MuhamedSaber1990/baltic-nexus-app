'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { asDate } from '@/lib/visits';
import { Empty, ErrorBox, Loading, PageHead, SignedIn } from '@/components/ui';

interface MyVisit { id: string; refNo: string; company: string; location: string | null; startDate: string; endDate: string; status: string }

/** Visits where the signed-in person is part of the delegation. */
export default function Page() {
  const t = useT();
  const f = useFormat();
  const { data, error } = useApi<MyVisit[]>('/me/visits');
  return (
    <SignedIn what={t('your visits')}>
      <PageHead eyebrow={t('Visit manager')} title={t('Your visits')} sub={t('Agendas the visit team has prepared for you.')} />
      <ErrorBox error={error} />
      {!data ? (!error && <Loading />) : data.length === 0 ? <Empty>{t('No visit agendas yet.')}</Empty> : (
        <div className="cards">
          {data.map((v) => (
            <Link key={v.id} href={`/visits/${v.id}`} className="panel visit-mine">
              <div className="eyebrow">{v.refNo}</div>
              <h3>{v.company}</h3>
              <div className="small muted">{f.date(asDate(v.startDate), { day: 'numeric', month: 'short' })} – {f.date(asDate(v.endDate), { day: 'numeric', month: 'short', year: 'numeric' })}{v.location ? ` · ${v.location}` : ''}</div>
            </Link>
          ))}
        </div>
      )}
    </SignedIn>
  );
}
