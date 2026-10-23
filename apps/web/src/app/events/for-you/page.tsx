'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { Chips, Empty, PageHead, SignedIn } from '@/components/ui';
import { EventCard, type EventItem } from '@/components/event-card';
import { useToast } from '@/components/providers';

interface Profile { cities: string[]; audienceTags: string[]; topicTags: string[]; formats: string[]; languages: string[]; digestFrequency: 'NONE' | 'WEEKLY' }

function ForYou() {
  const { data: meta } = useApi<{ cities: string[]; towns?: string[]; audiences: string[]; topics: string[] }>('/events/meta');
  const { data: saved } = useApi<Profile>('/me/interests');
  if (!saved || !meta) return null;
  return <Interests initial={saved} meta={meta} />;
}

function Interests({ initial, meta }: { initial: Profile; meta: { cities: string[]; towns?: string[]; audiences: string[]; topics: string[] } }) {
  const [p, setP] = useState<Profile>(initial);
  const { data: list, reload } = useApi<EventItem[]>('/me/for-you');
  const toast = useToast();

  async function save(next: Profile) {
    setP(next);
    await api('/me/interests', { method: 'PUT', json: next });
    reload();
  }
  return (
    <div className="split">
      <div className="panel">
        <span className="formlabel">Cities</span><Chips options={meta.cities.filter((c) => !meta.towns?.includes(c) || p.cities.includes(c))} value={p.cities} onChange={(cities) => save({ ...p, cities })} />
        <span className="formlabel">Audience</span><Chips options={meta.audiences} value={p.audienceTags} onChange={(audienceTags) => save({ ...p, audienceTags })} />
        <span className="formlabel">Topics</span><Chips options={meta.topics} value={p.topicTags} onChange={(topicTags) => save({ ...p, topicTags })} />
        <span className="formlabel">Format</span><Chips options={['IN_PERSON', 'ONLINE', 'HYBRID']} labels={{ IN_PERSON: 'In person', ONLINE: 'Online', HYBRID: 'Hybrid' }} value={p.formats} onChange={(formats) => save({ ...p, formats })} />
        <span className="formlabel">Language</span><Chips options={['en', 'lt', 'lv', 'et']} labels={{ en: 'English', lt: 'Lithuanian', lv: 'Latvian', et: 'Estonian' }} value={p.languages} onChange={(languages) => save({ ...p, languages })} />
        <label className="check" style={{ marginTop: 18 }}>
          <input type="checkbox" checked={p.digestFrequency === 'WEEKLY'} onChange={(e) => { save({ ...p, digestFrequency: e.target.checked ? 'WEEKLY' : 'NONE' }); toast(e.target.checked ? 'Weekly digest on.' : 'Weekly digest off.'); }} />
          <span><b>Weekly digest email</b><small>Upcoming events that match these interests, once a week.</small></span>
        </label>
      </div>
      <div>
        <div className="between" style={{ marginBottom: 10 }}><b className="small">{list?.length ?? 0} events match your interests</b><span className="mono">UPDATES AS YOU EDIT</span></div>
        {list?.length ? <div className="cards">{list.map((e) => <EventCard key={e.id} e={e} />)}</div> : <Empty>Pick a city and at least one audience or topic.</Empty>}
      </div>
    </div>
  );
}

export default function Page() {
  return <><PageHead eyebrow="Events Hub" title="Events for you" sub="Save your interests to get a personal list and a weekly digest." /><SignedIn what="your interests"><ForYou /></SignedIn></>;
}
