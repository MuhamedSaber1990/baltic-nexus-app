'use client';
import { useApi } from '@/lib/api';
import { Empty, PageHead, SignedIn } from '@/components/ui';
import { EventCard, type EventItem } from '@/components/event-card';

function Saved() {
  const { data } = useApi<EventItem[]>('/me/saved-events');
  return data?.length ? <div className="cards">{data.map((e) => <EventCard key={e.id} e={e} />)}</div> : <Empty>No saved events yet.</Empty>;
}
export default function Page() { return <><PageHead eyebrow="Events Hub" title="Saved events" /><SignedIn what="saved events"><Saved /></SignedIn></>; }
