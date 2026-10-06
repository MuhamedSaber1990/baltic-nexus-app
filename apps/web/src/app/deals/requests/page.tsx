'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { Empty, PageHead, SignedIn, Status } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { SECTORS, type Card } from '@/lib/deals';

interface R { id: string; status: string; createdAt: string; expiresAt: string; requestedBy: string; card: Card; disclosed: { companyName?: string } | null }
function List() {
  const { data, error } = useApi<R[]>('/firm/requests');
  if (error) return <Empty>{error.message}</Empty>;
  return data?.length ? <div className="cards">{data.map((r) => (
    <Link key={r.id} href={`/deals/requests/${r.id}`} className="panel" style={{ textDecoration: 'none', color: 'inherit', margin: 0 }}>
      <div className="between"><b>{r.disclosed?.companyName ?? r.card.shortSummary}</b><Status value={r.status} /></div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>{SECTORS[r.card.primarySector]} · sent by {r.requestedBy} on {fmtDate(r.createdAt)}{r.status === 'PENDING' ? ` · expires ${fmtDate(r.expiresAt)}` : ''}</p>
    </Link>))}</div> : <Empty>No requests yet. <Link href="/deals">Find opportunities</Link>.</Empty>;
}
export default function Page() { return <><PageHead eyebrow="Deal flow" title="Firm requests" sub="Every active member of your firm can see and continue these requests." /><SignedIn what="your firm’s requests"><List /></SignedIn></>; }
