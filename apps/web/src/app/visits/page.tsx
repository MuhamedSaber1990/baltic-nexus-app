'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { Empty, PageHead, SignedIn, Status } from '@/components/ui';
import { fmtDate } from '@/lib/format';

interface V { id: string; title: string; status: string; startDate: string; endDate: string; guestType: string; guests: { name: string; organization: string }[]; items: number; confirmed: number; pendingChanges: number }

function List() {
  const { data, error } = useApi<V[]>('/visits');
  if (error) return <Empty>{error.status === 403 ? 'Visit Management is for host-organization coordinators.' : error.message}</Empty>;
  if (!data) return null;
  if (!data.length) return <Empty>No visits yet. <Link href="/visits/new">Plan the first one</Link>.</Empty>;
  return (
    <div className="cols3">
      {data.map((v) => (
        <Link key={v.id} href={`/visits/${v.id}`} className="panel" style={{ textDecoration: 'none', color: 'inherit', margin: 0 }}>
          <div className="between"><span className="eyebrow">{fmtDate(v.startDate, { day: 'numeric', month: 'short', timeZone: 'UTC' })}–{fmtDate(v.endDate, { day: 'numeric', month: 'short', timeZone: 'UTC' })}</span><Status value={v.status} /></div>
          <h3 style={{ fontSize: 16, margin: '10px 0 4px' }}>{v.guests[0]?.name ?? v.title}</h3>
          <p className="small muted" style={{ margin: 0 }}>{v.guests[0]?.organization}</p>
          <p className="small" style={{ marginBottom: 0 }}>{v.confirmed} of {v.items} items confirmed{v.pendingChanges ? <> · <span className="badge warn">{v.pendingChanges} change request{v.pendingChanges > 1 ? 's' : ''}</span></> : null}</p>
        </Link>
      ))}
    </div>
  );
}

export default function Page() {
  return <><PageHead eyebrow="Visit management" title="Investor and consultant visits" sub="Plan programmes, coordinate partners and collect feedback in one place." actions={<Link className="btn" href="/visits/new">New visit</Link>} />
    <SignedIn what="visits"><List /></SignedIn></>;
}
