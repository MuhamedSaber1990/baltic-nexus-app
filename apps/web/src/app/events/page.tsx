'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { PageHead, Empty, ErrorBox, Loading } from '@/components/ui';
import { EventCard, type EventItem } from '@/components/event-card';
import { activeCount, EventFilters, filterQuery, NO_FILTERS, type EventFilterState } from '@/components/event-filters';
import { useSession, useToast } from '@/components/providers';

export default function EventsPage() {
  const t = useT();
  const [f, setF] = useState<EventFilterState>(NO_FILTERS);
  const qs = useMemo(() => filterQuery(f), [f]);
  const { data, error, loading, setData } = useApi<EventItem[]>(`/events?${qs}`);
  const { data: meta } = useApi<{ cities: string[]; towns?: string[]; audiences: string[]; topics: string[] }>('/events/meta');
  const { me } = useSession();
  const toast = useToast();
  const router = useRouter();

  async function save(e: EventItem) {
    if (!me?.user) { router.push('/login?returnTo=/events'); return; }
    await api(`/events/${e.id}/save`, { method: e.saved ? 'DELETE' : 'POST' });
    setData(data?.map((x) => (x.id === e.id ? { ...x, saved: !e.saved } : x)));
    toast(e.saved ? t('Removed from saved events.') : t('Saved. It will appear in your weekly digest.'));
  }
  const filtered = !!f.q || activeCount(f) > 0;

  return (
    <>
      <PageHead eyebrow={t('Events Hub')} title={t('Lithuanian ecosystem events')} sub={t('One deduplicated list of startup, tech, investor and research events from approved sources.')}
        actions={<Link className="btn secondary" href="/events/new">{t('Add an event')}</Link>} />
      <div className="eventslayout">
        <EventFilters value={f} onChange={setF} meta={meta} />
        <section style={{ minWidth: 0 }}>
          <input className="field search" style={{ width: '100%', marginBottom: 12 }} placeholder={t('Search events, organizers or venues')} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label={t('Search')} />
          <ErrorBox error={error} />
          <div className="between" style={{ marginBottom: 10 }}><b className="small">{t(data?.length === 1 ? '{n} event' : '{n} events', { n: data?.length ?? 0 })}</b><span className="mono">{t('TIMES IN LITHUANIAN TIME')}</span></div>
          {loading && !data ? <Loading /> : data?.length ? <div className="cards">{data.map((e) => <EventCard key={e.id} e={e} onSave={save} />)}</div>
            : <Empty>{filtered ? t('No events match these filters. Try fewer filters or a wider date range.')
                : <>{t('No upcoming events listed yet.')} <Link href="/events/new">{t('Add an event')}</Link></>}</Empty>}
        </section>
      </div>
    </>
  );
}
