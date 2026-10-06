'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useApi } from '@/lib/api';
import { Empty, PageHead } from '@/components/ui';
import { AnonCard } from '@/components/anon-card';
import { COUNTRIES, SECTORS, STAGES, type Card } from '@/lib/deals';

export default function Discover() {
  const [f, setF] = useState({ q: '', headquartersCountry: '', incorporationCountry: '', sector: '', stage: '', fundraising: '', maxEur: '' });
  const qs = useMemo(() => new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString(), [f]);
  const { data } = useApi<Card[]>(`/discover?${qs}`);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const baltic = ['EE', 'LV', 'LT'];
  return (
    <>
      <PageHead eyebrow="Deal flow" title="Find your next opportunity" sub="Opt-in startups across Estonia, Latvia and Lithuania. Names and contacts stay hidden until a startup accepts your request." />
      <div className="toolbar">
        <input className="field search" placeholder="Search the anonymous summaries" value={f.q} onChange={set('q')} aria-label="Search" />
        <select className="field" value={f.headquartersCountry} onChange={set('headquartersCountry')} aria-label="Headquarters"><option value="">Any HQ country</option>{Object.entries(COUNTRIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="field" value={f.incorporationCountry} onChange={set('incorporationCountry')} aria-label="Incorporation"><option value="">Any incorporation</option>{baltic.map((k) => <option key={k} value={k}>{COUNTRIES[k]}</option>)}</select>
        <select className="field" value={f.sector} onChange={set('sector')} aria-label="Sector"><option value="">All sectors</option>{Object.entries(SECTORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="field" value={f.stage} onChange={set('stage')} aria-label="Stage"><option value="">All stages</option>{Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="field" value={f.fundraising} onChange={set('fundraising')} aria-label="Fundraising"><option value="">Any status</option><option value="CURRENTLY_FUNDRAISING">Currently fundraising</option><option value="NOT_CURRENTLY_FUNDRAISING">Not fundraising</option></select>
        <select className="field" value={f.maxEur} onChange={set('maxEur')} aria-label="Amount"><option value="">Any amount</option><option value="500000">Up to €500K</option><option value="1000000">Up to €1M</option><option value="3000000">Up to €3M</option></select>
      </div>
      <div className="between" style={{ marginBottom: 10 }}><b className="small">{data?.length ?? 0} opportunities</b><span className="mono">ANONYMOUS LISTINGS</span></div>
      {data?.length ? <div className="cards">{data.map((c) => <AnonCard key={c.id} c={c} href={`/deals/${c.id}`} />)}</div>
        : <Empty>{Object.values(f).some(Boolean) ? 'No listings match these filters.' : <>No startups have opted in yet. Startups appear here only after they create a profile and choose to be discoverable. Running one? <Link href="/deals/startups">List it anonymously</Link>.</>}</Empty>}
    </>
  );
}
