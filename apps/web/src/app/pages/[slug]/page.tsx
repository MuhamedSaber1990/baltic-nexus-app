'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { PAGE_KINDS, REVENUE_BUCKETS, ROLE_NAMES, type Page as BizPage } from '@/lib/directory';
import { useCan, useSession, useToast } from '@/components/providers';
import { Empty, Field, Loading, PageHead, SignedIn, Status } from '@/components/ui';

interface Member { id: string; userId: string; name: string; headline: string | null; accountType: string; role: 'ADMIN' | 'MEMBER'; status: 'ACTIVE' | 'REQUESTED'; title: string | null; message?: string | null; requestedAt?: string }
type PageView = BizPage & { members: Member[]; myMembership: { id: string; role: string; status: string } | null; canManage: boolean };

function Join({ page, onDone }: { page: PageView; onDone: () => void }) {
  const toast = useToast();
  const { me } = useSession();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  if (!me?.user?.onboarded) return <p className="small muted">Finish setting up your account to link your profile to this page.</p>;
  if (!open) return <button className="btn small" onClick={() => setOpen(true)}>I work here</button>;
  async function send() {
    try { await api(`/pages/${page.id}/join`, { method: 'POST', json: { title: title || undefined, message: message || undefined } }); toast('Request sent to the page admins.'); onDone(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="stack">
      <Field label="Your job title"><input id="join-title" className="field" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Message to the admins (optional)"><textarea id="join-message" className="field" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
      <div className="btnrow"><button className="btn small" onClick={send}>Send request</button><button className="textbtn" onClick={() => setOpen(false)}>Cancel</button></div>
    </div>
  );
}

function Contact({ page }: { page: PageView }) {
  const can = useCan();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  if (page.myMembership?.status === 'ACTIVE' || !(can('connect.viaPage') || can('connect.anyone'))) return null;
  if (sent) return <div className="panel"><p className="small" style={{ margin: 0 }}>Request sent to the page’s admin.</p></div>;
  async function send() {
    try { await api('/connections', { method: 'POST', json: { pageId: page.id, note: note || undefined } }); setSent(true); toast('Request sent.'); } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="panel stack">
      <p className="sectiontitle" style={{ margin: 0 }}>Contact {page.name}</p>
      <textarea id="page-contact-note" className="field" maxLength={500} placeholder="What would you like to discuss?" value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn small" style={{ justifySelf: 'start' }} onClick={send}>Send a connection request</button>
    </div>
  );
}

function View() {
  const { slug } = useParams<{ slug: string }>();
  const { data: p, error, reload } = useApi<PageView>(`/pages/${slug}`);
  const toast = useToast();
  const { refresh } = useSession();
  if (error) return <Empty>{error.message}</Empty>;
  if (!p) return <Loading />;
  const members = p.members.filter((m) => m.status === 'ACTIVE');
  async function leave() {
    try { await api(`/pages/${p!.id}/leave`, { method: 'POST' }); toast('Done.'); await refresh(); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <>
      <PageHead eyebrow={PAGE_KINDS[p.kind]} title={p.name} sub={[p.industry, p.city, p.country].filter(Boolean).join(' · ')}
        actions={<>{p.status !== 'ACTIVE' && <Status value="PAUSED" text="Suspended" />}{p.canManage && <Link className="btn small secondary" href={`/pages/${p.slug}/manage`}>Manage page</Link>}</>} />
      <div className="grid2">
        <div className="stack">
          <div className="panel">
            <p className="sectiontitle">About</p>
            {p.description ? <p style={{ whiteSpace: 'pre-line', margin: 0 }}>{p.description}</p> : <p className="small muted" style={{ margin: 0 }}>No description yet.</p>}
            <div className="list" style={{ marginTop: 12 }}>
              {p.website && <div className="listrow"><span>Website</span><a href={p.website} target="_blank" rel="noopener noreferrer">{p.website.replace(/^https?:\/\//, '')} ↗</a></div>}
              {p.sizeBucket && <div className="listrow"><span>Employees</span><span>{p.sizeBucket}</span></div>}
              {p.revenueBucket && <div className="listrow"><span>Yearly revenue</span><span>{REVENUE_BUCKETS[p.revenueBucket]}</span></div>}
            </div>
          </div>
        </div>
        <div className="stack">
          <div className="panel">
            <p className="sectiontitle">People on Baltic Nexus ({members.length})</p>
            <div className="list">{members.map((m) => (
              <Link key={m.id} href={`/people/${m.userId}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
                <span><b>{m.name}</b><span className="small muted">{m.title ? ` · ${m.title}` : ''}{m.headline && !m.title ? ` · ${m.headline}` : ''}</span></span>
                <span className="small muted">{m.role === 'ADMIN' ? 'Admin' : ROLE_NAMES[m.accountType]}</span>
              </Link>))}</div>
          </div>
          <Contact page={p} />
          <div className="panel">
            {p.myMembership?.status === 'ACTIVE' ? <div className="between"><span className="small">Your profile is linked to this page.</span><button className="textbtn danger" onClick={leave}>Leave page</button></div>
              : p.myMembership?.status === 'REQUESTED' ? <div className="between"><span className="small">Your request is waiting for the page admins.</span><button className="textbtn" onClick={leave}>Withdraw</button></div>
              : <Join page={p} onDone={reload} />}
          </div>
        </div>
      </div>
    </>
  );
}

export default function Page() { return <SignedIn what="this page"><View /></SignedIn>; }
