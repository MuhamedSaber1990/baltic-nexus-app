'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { Empty, ErrorBox, PageHead, SignedIn, Status } from '@/components/ui';
import { emptyOpp, emptyProfile, OppFields, oppPayload, ProfileFields, profilePayload } from '@/components/startup-form';
import { useSession } from '@/components/providers';
import { STAGES } from '@/lib/deals';

interface Mine { id: string; companyName: string; visibilityStatus: string; pendingRequests: number; pendingInvitations: number; stage?: string }

function MyStartups() {
  const { data } = useApi<Mine[]>('/startups/mine');
  const { refresh } = useSession();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [p, setP] = useState(emptyProfile);
  const [o, setO] = useState(emptyOpp);
  const [err, setErr] = useState<Error>();
  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined);
    try { const r = await api<{ id: string }>('/startups', { method: 'POST', json: { profile: profilePayload(p), opportunity: oppPayload(o) } }); await refresh(); router.push(`/deals/startups/${r.id}`); }
    catch (x) { setErr(x as Error); }
  }
  return (
    <div className="stack">
      {data?.length ? <div className="cards">{data.map((s) => (
        <Link key={s.id} href={`/deals/startups/${s.id}`} className="panel" style={{ textDecoration: 'none', color: 'inherit', margin: 0 }}>
          <div className="between"><b>{s.companyName}</b><Status value={s.visibilityStatus} text={s.visibilityStatus === 'ACTIVE' ? 'In discovery' : undefined} /></div>
          <p className="small muted" style={{ margin: '6px 0 0' }}>{s.stage ? STAGES[s.stage] : ''} · {s.pendingRequests} pending request{s.pendingRequests === 1 ? '' : 's'} · {s.pendingInvitations} visit invitation{s.pendingInvitations === 1 ? '' : 's'}</p>
        </Link>))}</div> : !creating && <Empty>You have no startup profiles yet.</Empty>}
      {!creating ? <div><button className="btn" onClick={() => setCreating(true)}>Add a startup profile</button></div> : (
        <form className="panel" onSubmit={create}>
          <p className="notice">Eligible if incorporated or headquartered in Estonia, Latvia or Lithuania. Nothing is shown to investors until you preview your anonymous card and opt in. Company details stay private until you accept an investor and choose what to share (see the <a href="/privacy">privacy notice</a>).</p>
          <p className="sectiontitle" style={{ marginTop: 16 }}>Company</p><ProfileFields p={p} set={setP} />
          <p className="sectiontitle" style={{ marginTop: 20 }}>Fundraising</p><OppFields o={o} set={setO} />
          <ErrorBox error={err} />
          <div className="btnrow"><button className="btn">Create draft profile</button><button type="button" className="btn secondary" onClick={() => setCreating(false)}>Cancel</button></div>
        </form>)}
    </div>
  );
}
export default function Page() { return <><PageHead eyebrow="Deal flow" title="My startups" sub="You control what investors see and what you share." /><SignedIn what="your startups"><MyStartups /></SignedIn></>; }
