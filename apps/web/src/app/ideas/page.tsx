'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { KINDS, SECTORS, STAGES, type IdeaCard } from '@/lib/ideas';
import { IdeaCardView } from '@/components/idea-card';
import { useCan } from '@/components/providers';
import { Empty, ErrorBox, Loading, PageHead, SignedIn } from '@/components/ui';

function Browse() {
  const can = useCan();
  const [f, setF] = useState({ q: '', sector: '', kind: '', stage: '', raising: '' });
  const allowed = can('ideas.browse');
  const { data, error } = useApi<IdeaCard[]>(allowed ? `/ideas?${new URLSearchParams(Object.entries(f).filter(([, v]) => v))}` : null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  if (!allowed) return <Empty>The Idea Panel is for approved Investors and Businesses. {can('ideas.create') ? <>Post your own idea from <Link href="/ideas/mine">My ideas</Link>.</> : 'Apply for a role from your account page.'}</Empty>;
  return (
    <>
      <div className="toolbar">
        <input id="ideas-q" className="field search" placeholder="Search summaries" value={f.q} onChange={set('q')} aria-label="Search ideas" />
        <select id="ideas-kind" className="field" value={f.kind} onChange={set('kind')} aria-label="Kind"><option value="">All kinds</option>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select id="ideas-sector" className="field" value={f.sector} onChange={set('sector')} aria-label="Sector"><option value="">All sectors</option>{Object.entries(SECTORS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select id="ideas-stage" className="field" value={f.stage} onChange={set('stage')} aria-label="Stage"><option value="">All stages</option>{Object.entries(STAGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select id="ideas-raising" className="field" value={f.raising} onChange={set('raising')} aria-label="Raising"><option value="">Raising or not</option><option value="true">Raising now</option></select>
      </div>
      <ErrorBox error={error} />
      {!data ? <Loading /> : data.length ? <div className="ideacards">{data.map((c) => <IdeaCardView key={c.id} c={c} href={`/ideas/${c.id}`} />)}</div>
        : <Empty>No ideas match yet. Ideas appear here once their authors publish them.</Empty>}
    </>
  );
}

export default function Page() { return <><PageHead eyebrow="Idea Panel" title="Pitches, patents and concepts" sub="Every idea is anonymous until its author accepts your contact request and chooses what to share." /><SignedIn what="the Idea Panel"><Browse /></SignedIn></>; }
