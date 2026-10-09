'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { KINDS } from '@/lib/ideas';
import { useCan } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn, Status } from '@/components/ui';

interface Mine { id: string; kind: string; title: string; summary: string; status: string; visibility: string; pendingRequests: number }

function MyIdeas() {
  const can = useCan();
  const { data } = useApi<Mine[]>('/ideas/mine');
  if (!can('ideas.create')) return <Empty>Posting ideas is part of approved Startup and Entrepreneur accounts. Apply for a role from your account page.</Empty>;
  if (!data) return <Loading />;
  return data.length ? (
    <div className="panel list">{data.map((i) => (
      <Link key={i.id} href={`/ideas/${i.id}/manage`} className="listrow stackrow" style={{ color: 'inherit', textDecoration: 'none' }}>
        <div className="between"><b>{i.title}</b><span className="row">{i.pendingRequests > 0 && <span className="badge warn">{i.pendingRequests} waiting</span>}<Status value={i.status} /></span></div>
        <p className="small muted" style={{ margin: '4px 0 0' }}>{KINDS[i.kind]} · {i.visibility.toLowerCase()} · {i.summary}</p>
      </Link>))}</div>
  ) : <Empty>No ideas yet. <Link href="/ideas/new">Post your first one</Link>; it stays a private draft until you publish it.</Empty>;
}

export default function Page() {
  const can = useCan();
  return <><PageHead eyebrow="Idea Panel" title="My ideas" actions={can('ideas.create') ? <><Link className="btn small secondary" href="/ideas/inbox">Requests</Link><Link className="btn small" href="/ideas/new">New idea</Link></> : undefined} /><SignedIn what="your ideas"><MyIdeas /></SignedIn></>;
}
