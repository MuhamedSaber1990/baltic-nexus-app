'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { PAGE_KINDS, type Page as BizPage } from '@/lib/directory';
import { useCan, useSession } from '@/components/providers';
import { Empty, ErrorBox, Loading, PageHead, SignedIn, Status } from '@/components/ui';

interface Mine { id: string; role: string; status: string; page: { id: string; slug: string; name: string; kind: string; status: string } }

function Pages() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const searchable = can('pages.search');
  const { data, error } = useApi<BizPage[]>(searchable ? `/pages?${new URLSearchParams({ ...(q ? { q } : {}), ...(kind ? { kind } : {}) })}` : null);
  const { data: mine } = useApi<Mine[]>('/pages/mine');
  return (
    <div className="stack">
      {!!mine?.length && (
        <div className="panel"><p className="sectiontitle">Your pages</p><div className="list">{mine.map((m) => (
          <Link key={m.id} href={`/pages/${m.page.slug}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span><b>{m.page.name}</b><span className="small muted"> · {PAGE_KINDS[m.page.kind]}</span></span>
            <span className="row">{m.role === 'ADMIN' && <span className="badge info">Admin</span>}{m.status === 'REQUESTED' && <Status value="PENDING" text="Waiting for approval" />}</span>
          </Link>))}</div></div>
      )}
      {searchable ? (
        <>
          <div className="toolbar">
            <input id="pages-q" className="field search" placeholder="Search companies, startups and investment firms" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search pages" />
            <select id="pages-kind" className="field" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind"><option value="">All kinds</option>{Object.entries(PAGE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </div>
          <ErrorBox error={error} />
          {!data ? <Loading /> : data.length ? <div className="panel list">{data.map((p) => (
            <Link key={p.id} href={`/pages/${p.slug}`} className="listrow" style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
              <div className="between"><b>{p.name}</b><span className="badge">{PAGE_KINDS[p.kind]}</span></div>
              <p className="small muted" style={{ margin: '4px 0 0' }}>{[p.industry, p.city, p.sizeBucket && `${p.sizeBucket} people`, `${p.memberCount ?? 0} on Baltic Nexus`].filter(Boolean).join(' · ')}</p>
            </Link>))}</div> : <Empty>No pages match yet.</Empty>}
        </>
      ) : <Empty>Searching pages is part of approved roles. You can still open a page someone shares with you and ask to join it.</Empty>}
    </div>
  );
}

export default function Page() {
  const can = useCan();
  const { me } = useSession();
  return <><PageHead eyebrow="Network" title="Business Pages" sub="Companies, startups and investment firms, and the people who work there."
    actions={me?.user && can('pages.create') ? <Link className="btn small" href="/pages/new">Create a page</Link> : undefined} /><SignedIn what="pages"><Pages /></SignedIn></>;
}
