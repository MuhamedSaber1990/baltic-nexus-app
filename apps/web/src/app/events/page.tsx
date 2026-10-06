'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, useApi } from '@/lib/api';
import { PageHead, Empty, ErrorBox, Loading } from '@/components/ui';
import { EventCard, type EventItem } from '@/components/event-card';
import { useSession, useToast } from '@/components/providers';

export default function EventsPage() {
  const [f, setF] = useState({ q: '', city: 'Vilnius', audience: '', topic: '', format: '', lang: '', days: '' });
  const qs = useMemo(() => new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString(), [f]);
  const { data, error, loading, setData } = useApi<EventItem[]>(`/events?${qs}`);
  const { data: meta } = useApi<{ cities: string[]; audiences: string[]; topics: string[] }>('/events/meta');
  const { me } = useSession();
  const toast = useToast();
  const router = useRouter();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function save(e: EventItem) {
    if (!me?.user) { router.push('/login?returnTo=/events'); return; }
    await api(`/events/${e.id}/save`, { method: e.saved ? 'DELETE' : 'POST' });
    setData(data?.map((x) => (x.id === e.id ? { ...x, saved: !e.saved } : x)));
    toast(e.saved ? 'Removed from saved events.' : 'Saved. It will appear in your weekly digest.');
  }

  return (
    <>
      <PageHead eyebrow="Events Hub" title="Baltic ecosystem events" sub="One deduplicated list of startup, tech, investor and research events from approved sources." />
      <div className="toolbar">
        <input className="field search" placeholder="Search events, organizers or venues" value={f.q} onChange={set('q')} aria-label="Search" />
        <select className="field" value={f.city} onChange={set('city')} aria-label="City">
          {(meta?.cities ?? ['Vilnius', 'Riga', 'Tallinn']).map((c) => <option key={c}>{c}</option>)}<option value="">All Baltic cities</option>
        </select>
        <select className="field" value={f.audience} onChange={set('audience')} aria-label="Audience"><option value="">All audiences</option>{meta?.audiences.map((a) => <option key={a}>{a}</option>)}</select>
        <select className="field" value={f.topic} onChange={set('topic')} aria-label="Topic"><option value="">All topics</option>{meta?.topics.map((t) => <option key={t}>{t}</option>)}</select>
        <select className="field" value={f.format} onChange={set('format')} aria-label="Format"><option value="">Any format</option><option value="IN_PERSON">In person</option><option value="ONLINE">Online</option><option value="HYBRID">Hybrid</option></select>
        <select className="field" value={f.lang} onChange={set('lang')} aria-label="Language"><option value="">Any language</option><option value="en">English</option><option value="lt">Lithuanian</option><option value="lv">Latvian</option><option value="et">Estonian</option></select>
        <select className="field" value={f.days} onChange={set('days')} aria-label="Date"><option value="">Any date</option><option value="7">Next 7 days</option><option value="14">Next 14 days</option><option value="30">Next 30 days</option></select>
      </div>
      <ErrorBox error={error} />
      <div className="between" style={{ marginBottom: 10 }}><b className="small">{data?.length ?? 0} events</b><span className="mono">TIMES IN VILNIUS TIME</span></div>
      {loading && !data ? <Loading /> : data?.length ? <div className="cards">{data.map((e) => <EventCard key={e.id} e={e} onSave={save} />)}</div>
        : <Empty>{f.q || f.audience || f.topic || f.format || f.lang || f.days
            ? 'No events match these filters. Try another city or a wider date range.'
            : <>No upcoming events listed{f.city ? ` in ${f.city}` : ''} yet. Organizing one? <Link href="/events/submit">Submit it</Link>.</>}</Empty>}
    </>
  );
}
