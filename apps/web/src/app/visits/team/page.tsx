'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { Empty, ErrorBox, Field, PageHead, SignedIn } from '@/components/ui';
import { useSession, useToast } from '@/components/providers';
import { fmtDate } from '@/lib/format';

interface Host { id: string; name: string; members: { id: string; role: string; name: string; email: string; isMe: boolean }[]; invites: { id: string; email: string; role: string; createdAt: string }[] }

function HostCard({ h, reload }: { h: Host; reload: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('COORDINATOR');
  async function add() {
    try {
      const r = await api<{ added: boolean }>(`/hosts/${h.id}/members`, { method: 'POST', json: { email, role } });
      toast(r.added ? 'Added. They can open Visits now.' : 'Invitation saved. It applies when they first sign in with this email.');
      setEmail(''); reload();
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  const act = async (path: string, msg: string) => { try { await api(path, { method: 'POST' }); toast(msg); reload(); } catch (e) { toast((e as Error).message, 'error'); } };
  return (
    <div className="panel">
      <p className="sectiontitle">{h.name}</p>
      <div className="list">
        {h.members.map((m) => (
          <div key={m.id} className="listrow"><span>{m.name} <span className="small muted">· {m.email}</span></span>
            <span className="row"><span className="badge">{m.role === 'HOST_ADMIN' ? 'Host admin' : 'Coordinator'}</span>
              {!m.isMe && <button className="textbtn danger" onClick={() => confirm(`Remove ${m.name}?`) && act(`/hosts/${h.id}/members/${m.id}/remove`, 'Removed. Their access ends now.')}>Remove</button>}</span></div>))}
        {h.invites.map((i) => (
          <div key={i.id} className="listrow"><span>{i.email} <span className="small muted">· invited {fmtDate(i.createdAt)}, not signed in yet</span></span>
            <span className="row"><span className="badge warn">Invited</span><button className="textbtn danger" onClick={() => act(`/hosts/${h.id}/invites/${i.id}/cancel`, 'Invitation cancelled.')}>Cancel</button></span></div>))}
        {!h.members.length && !h.invites.length && <p className="small muted">No coordinators yet.</p>}
      </div>
      <div className="formgrid" style={{ marginTop: 12 }}>
        <Field label="Work email"><input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Role"><select className="field" value={role} onChange={(e) => setRole(e.target.value)}><option value="COORDINATOR">Coordinator</option><option value="HOST_ADMIN">Host admin (can manage this list)</option></select></Field>
      </div>
      <div className="btnrow"><button className="btn small" disabled={!email} onClick={add}>Add coordinator</button></div>
    </div>
  );
}

function Team() {
  const { data, error, reload } = useApi<Host[]>('/hosts/manage');
  const { me } = useSession();
  const toast = useToast();
  const [name, setName] = useState('');
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;
  async function create() { try { await api('/hosts', { method: 'POST', json: { name } }); setName(''); toast('Host organization created.'); reload(); } catch (e) { toast((e as Error).message, 'error'); } }
  return (
    <div className="stack">
      {data.length ? data.map((h) => <HostCard key={h.id} h={h} reload={reload} />) : <Empty>You do not manage any host organization.</Empty>}
      {me?.workspaces?.admin && (
        <div className="panel"><p className="sectiontitle">New host organization</p>
          <div className="row"><input className="field" style={{ flex: 1 }} placeholder="Organization name" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn small" disabled={name.length < 2} onClick={create}>Create</button></div></div>)}
    </div>
  );
}

export default function Page() {
  return <><PageHead eyebrow="Visit management" title="Coordinators" sub="People who can plan visits for each host organization. Invited people get access when they sign in with the same email." /><SignedIn what="coordinators"><Team /></SignedIn></>;
}
