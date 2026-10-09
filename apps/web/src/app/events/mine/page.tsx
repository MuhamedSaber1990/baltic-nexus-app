'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useCan } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn, Status } from '@/components/ui';

interface Attending { status: string; event: { id: string; title: string; startsAt: string; venueName: string | null; city: string; origin: string; cancelledAt: string | null } }
interface Organizing { id: string; title: string; startsAt: string; status: string; visibility: string; capacity: number | null; registered: number }

function Mine() {
  const can = useCan();
  const { data: going } = useApi<Attending[]>('/me/attending');
  const { data: org } = useApi<Organizing[]>(can('events.create') ? '/me/organizing' : null);
  return (
    <div className="grid2">
      <div className="panel"><p className="sectiontitle">Attending</p>
        {!going ? <Loading /> : going.length ? <div className="list">{going.map((a) => (
          <Link key={a.event.id} href={`/events/${a.event.id}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span><b>{a.event.title}</b><br /><span className="small muted">{fmtDateTime(a.event.startsAt)} · {a.event.venueName ?? a.event.city}</span></span>
            <Status value={a.event.cancelledAt ? 'CANCELLED' : a.status === 'WAITLISTED' ? 'PENDING' : 'CONFIRMED'} text={a.event.cancelledAt ? 'Cancelled' : a.status === 'WAITLISTED' ? 'Waitlist' : a.status === 'GOING' ? 'Going' : 'Registered'} />
          </Link>))}</div> : <Empty>Nothing yet. <Link href="/events">Browse events</Link>.</Empty>}
      </div>
      {can('events.create') && <div className="panel"><div className="between"><p className="sectiontitle" style={{ margin: 0 }}>Organizing</p><Link className="btn small" href="/events/new">Create an event</Link></div>
        {!org ? <Loading /> : org.length ? <div className="list" style={{ marginTop: 10 }}>{org.map((e) => (
          <Link key={e.id} href={`/events/${e.id}/manage`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span><b>{e.title}</b><br /><span className="small muted">{fmtDateTime(e.startsAt)} · {e.registered}{e.capacity ? ` of ${e.capacity}` : ''} registered{e.visibility === 'PRIVATE' ? ' · private' : ''}</span></span>
            <Status value={e.status} />
          </Link>))}</div> : <p className="small muted">You haven’t created events yet.</p>}
      </div>}
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Events" title="My events" /><SignedIn what="your events"><Mine /></SignedIn></>; }
