'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import type { IdeaCard } from '@/lib/ideas';
import { Empty, Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { fmtDate } from '@/lib/format';

interface Sent { id: string; status: string; createdAt: string; card: IdeaCard; companyName: string | null; title: string | null }

function SentList() {
  const { data } = useApi<Sent[]>('/ideas/requests/sent');
  if (!data) return <Loading />;
  return data.length ? <div className="panel list">{data.map((r) => (
    <Link key={r.id} href={`/ideas/requests/${r.id}`} className="listrow stackrow" style={{ color: 'inherit', textDecoration: 'none' }}>
      <div className="between"><b>{[r.title, r.companyName].filter(Boolean).join(' · ') || r.card.summary.slice(0, 90)}</b><Status value={r.status === 'ACCEPTED' ? 'CONFIRMED' : r.status} text={r.status.toLowerCase().replace(/_/g, ' ')} /></div>
      <p className="small muted" style={{ margin: '4px 0 0' }}>Sent {fmtDate(r.createdAt)}</p>
    </Link>))}</div> : <Empty>No requests yet. <Link href="/ideas">Browse the Idea Panel</Link>.</Empty>;
}

export default function Page() { return <><PageHead eyebrow="Idea Panel" title="My contact requests" sub="Three new requests a day. Authors have 14 days to answer." /><SignedIn what="your requests"><SentList /></SignedIn></>; }
