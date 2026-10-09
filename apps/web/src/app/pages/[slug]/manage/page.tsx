'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { Page as BizPage } from '@/lib/directory';
import { PageForm } from '@/components/page-form';
import { useSession, useToast } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';

interface Member { id: string; userId: string; name: string; headline: string | null; role: 'ADMIN' | 'MEMBER'; status: 'ACTIVE' | 'REQUESTED'; title: string | null; message?: string | null; requestedAt?: string }
type View = BizPage & { members: Member[]; canManage: boolean };

function Manage() {
  const { slug } = useParams<{ slug: string }>();
  const { data: p, error, reload } = useApi<View>(`/pages/${slug}`);
  const toast = useToast();
  const { me, refresh } = useSession();
  if (error) return <Empty>{error.message}</Empty>;
  if (!p) return <Loading />;
  if (!p.canManage) return <Empty>Only this page’s admins can manage it.</Empty>;
  const requests = p.members.filter((m) => m.status === 'REQUESTED');
  const members = p.members.filter((m) => m.status === 'ACTIVE');
  async function act(m: Member, action: string, done: string) {
    try { await api(`/pages/${p!.id}/members/${m.id}/${action}`, { method: 'POST' }); toast(done); await refresh(); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <>
      <PageHead eyebrow="Manage page" title={p.name} actions={<Link className="btn small secondary" href={`/pages/${p.slug}`}>View page</Link>} />
      <div className="grid2">
        <div className="panel">
          <p className="sectiontitle">Details</p>
          <PageForm initial={p} submitLabel="Save changes" onSubmit={async (v) => { await api(`/pages/${p.id}`, { method: 'PATCH', json: v }); toast('Saved.'); reload(); }} />
        </div>
        <div className="stack">
          <div className="panel">
            <p className="sectiontitle">Requests to join ({requests.length})</p>
            {requests.length ? <div className="list">{requests.map((m) => (
              <div key={m.id} className="listrow" style={{ display: 'block' }}>
                <div className="between"><Link href={`/people/${m.userId}`}><b>{m.name}</b></Link><span className="small muted">{m.requestedAt ? fmtDateTime(m.requestedAt) : ''}</span></div>
                <p className="small" style={{ margin: '4px 0' }}>{m.title ?? m.headline ?? ''}</p>
                {m.message && <p className="small muted" style={{ margin: '4px 0' }}>“{m.message}”</p>}
                <div className="btnrow"><button className="btn small" onClick={() => act(m, 'approve', `${m.name} is now on the page.`)}>Approve</button>
                  <button className="btn small secondary" onClick={() => act(m, 'decline', 'Declined.')}>Decline</button></div>
              </div>))}</div> : <p className="small muted">No requests waiting.</p>}
          </div>
          <div className="panel">
            <p className="sectiontitle">Members ({members.length})</p>
            <div className="list">{members.map((m) => (
              <div key={m.id} className="listrow">
                <span><b>{m.name}</b><span className="small muted">{m.title ? ` · ${m.title}` : ''}{m.role === 'ADMIN' ? ' · Admin' : ''}</span></span>
                {m.userId !== me?.user?.id && <span className="row">
                  {m.role === 'MEMBER' ? <button className="textbtn" onClick={() => act(m, 'make-admin', `${m.name} is now an admin.`)}>Make admin</button>
                    : <button className="textbtn" onClick={() => act(m, 'make-member', `${m.name} is no longer an admin.`)}>Remove admin</button>}
                  <button className="textbtn danger" onClick={() => act(m, 'remove', `${m.name} was removed.`)}>Remove</button>
                </span>}
              </div>))}</div>
            <p className="small muted" style={{ marginBottom: 0 }}>A page always keeps at least one admin.</p>
          </div>
        </div>
      </div>
    </>
  );
}

export default function Page() { return <SignedIn what="this page"><Manage /></SignedIn>; }
