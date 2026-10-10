'use client';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useApi } from '@/lib/api';
import { label } from '@/lib/format';
import { useFormat, useT } from '@/lib/i18n';
import { defaultRange, type VisitItem } from '@/lib/reports';
import { AdminOnly } from '@/components/admin-only';
import { VisitRange } from '@/components/visit-range';
import { Empty, Loading, PageHead, Stars } from '@/components/ui';

interface Detail { investor: { id: string; displayName: string; email: string; headline: string | null; city: string | null; firms: { name: string; slug: string; title: string | null }[] }; items: VisitItem[] }

function Timeline() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const t = useT();
  const fm = useFormat();
  const [range, setRange] = useState(() => ({ ...defaultRange(), ...(sp.get('from') ? { from: sp.get('from')! } : {}), ...(sp.get('to') ? { to: sp.get('to')! } : {}) }));
  const [now] = useState(() => Date.now());
  const { data, error } = useApi<Detail>(`/admin/reports/investors/${id}?${new URLSearchParams(range)}`);
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  const p = data.investor;
  return (
    <>
      <PageHead eyebrow={t('Investor visits')} title={p.displayName} sub={[p.firms.map((f) => f.title ? `${f.title}, ${f.name}` : f.name).join(' · '), p.headline, p.city, p.email].filter(Boolean).join(' · ')} />
      <div className="stack">
        <VisitRange value={range} onChange={setRange} />
        {data.items.length ? <div className="panel list">{data.items.map((i, n) => (
          <div key={n} className="listrow stackrow" style={new Date(i.at).getTime() > now ? {} : { opacity: 0.8 }}>
            <div className="between"><span><span className={`badge ${i.type === 'EVENT' ? 'info' : 'good'}`}>{i.type === 'EVENT' ? t('Event') : t('Meeting')}</span> <b>{i.type === 'MEETING' && i.with ? t('Meeting with {name}', { name: i.with }) : i.title}</b></span><span className="small muted">{t(label(i.status))}</span></div>
            <p className="small muted" style={{ margin: '4px 0 0' }}>{fm.date(i.at)} · {fm.time(i.at)}{i.endsAt ? `–${fm.time(i.endsAt)}` : ''}{i.where ? ` · ${i.where}` : ''}{i.atEvent ? ` · ${t('at {event}', { event: i.atEvent })}` : ''}</p>
            {i.rating != null && <div className="small row" style={{ marginTop: 4 }}>{t('Their rating')} <Stars value={i.rating} /></div>}
          </div>))}</div> : <Empty>{t('No events or meetings in this period.')}</Empty>}
      </div>
    </>
  );
}

export default function Page() { return <AdminOnly><Suspense fallback={<Loading />}><Timeline /></Suspense></AdminOnly>; }
