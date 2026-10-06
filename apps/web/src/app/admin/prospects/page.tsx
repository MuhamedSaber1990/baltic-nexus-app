'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { ErrorBox, Field, PageHead, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { COUNTRIES } from '@/lib/deals';
import { fmtDate } from '@/lib/format';

interface P { id: string; companyName: string; country: string; website: string | null; sourceUrl: string; dateChecked: string; status: string; outreachChannel: string | null; outreachOutcome: string | null;
  invitations: { status: string; sentAt: string; expiresAt: string; sentTo: string }[] }
interface Accounts { users: { id: string; displayName: string; email: string; status: string; authProvider: string }[]; firms: { id: string; name: string; status: string }[] }

function Prospects() {
  const { data, reload } = useApi<P[]>('/admin/prospects');
  const { data: acc, reload: reloadAcc } = useApi<Accounts>('/admin/accounts');
  const toast = useToast();
  const [f, setF] = useState({ companyName: '', country: 'LT', website: '', publicDescription: '', sourceUrl: '', dateChecked: new Date().toISOString().slice(0, 10) });
  const [inv, setInv] = useState<Record<string, { email: string; channel: string }>>({});
  const [link, setLink] = useState<string>();
  const [err, setErr] = useState<Error>();
  async function add(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined);
    try { await api('/admin/prospects', { method: 'POST', json: { ...f, website: f.website || undefined, publicDescription: f.publicDescription || undefined } }); setF({ ...f, companyName: '', website: '', publicDescription: '', sourceUrl: '' }); reload(); }
    catch (x) { setErr(x as Error); }
  }
  async function invite(id: string) {
    const x = inv[id]; if (!x?.email) return;
    try { const r = await api<{ demoLink?: string }>(`/admin/prospects/${id}/invite`, { method: 'POST', json: { email: x.email, channel: x.channel || 'Email' } }); setLink(r.demoLink); toast('Invitation sent.'); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  async function outcome(id: string, outreachOutcome: string) { await api(`/admin/prospects/${id}`, { method: 'PATCH', json: { outreachOutcome } }); reload(); }
  async function status(kind: 'users' | 'firms', id: string, s: string) { await api(`/admin/${kind}/${id}/status`, { method: 'POST', json: { status: s } }); toast('Status updated.'); reloadAcc(); }
  return (
    <div className="stack">
      <p className="notice">Pre-profiles stay private: never in investor search. Use a business contact, check the country’s outreach rules, and honor every opt-out. Unanswered pre-profiles are removed 90 days after the invitation.</p>
      {link && <p className="notice" style={{ wordBreak: 'break-all' }}>Demo mode claim link: <a href={link}>{link}</a></p>}
      <div className="tablewrap"><table className="table"><thead><tr><th>Company</th><th>Source</th><th>Status</th><th>Outreach</th><th>Invite</th></tr></thead><tbody>
        {data?.map((p) => (
          <tr key={p.id}>
            <td><b>{p.companyName}</b><div className="small muted">{COUNTRIES[p.country]}{p.website ? ` · ${p.website}` : ''}</div></td>
            <td className="small"><a href={p.sourceUrl} target="_blank" rel="noopener noreferrer">source</a><div className="muted">checked {fmtDate(p.dateChecked)}</div></td>
            <td><Status value={p.status} />{p.invitations[0] && <div className="small muted">{p.invitations[0].status.toLowerCase()} · {fmtDate(p.invitations[0].sentAt)}</div>}</td>
            <td className="small">{p.outreachChannel ?? '–'}<input className="field" style={{ marginTop: 4 }} placeholder="Outcome" defaultValue={p.outreachOutcome ?? ''} onBlur={(e) => e.target.value !== (p.outreachOutcome ?? '') && outcome(p.id, e.target.value)} /></td>
            <td>{['DO_NOT_CONTACT', 'DECLINED', 'CLAIMED'].includes(p.status) ? <span className="small muted">No further contact</span> : <div className="stack" style={{ gap: 6 }}>
              <input className="field" placeholder="Business email" value={inv[p.id]?.email ?? ''} onChange={(e) => setInv({ ...inv, [p.id]: { channel: inv[p.id]?.channel ?? 'Email', email: e.target.value } })} />
              <button className="btn small secondary" onClick={() => invite(p.id)}>Send claim invitation</button></div>}</td>
          </tr>))}
      </tbody></table></div>
      <form className="panel" onSubmit={add}>
        <p className="sectiontitle">Add a prospect from an approved source</p>
        <p className="small muted">Basic business information only: no founder contacts, fundraising data or pitch materials from third parties.</p>
        <div className="formgrid">
          <Field label="Company name"><input className="field" required value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} /></Field>
          <Field label="Country"><select className="field" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>{['LT', 'LV', 'EE'].map((c) => <option key={c} value={c}>{COUNTRIES[c]}</option>)}</select></Field>
          <Field label="Website"><input className="field" type="url" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></Field>
          <Field label="Source URL"><input className="field" type="url" required value={f.sourceUrl} onChange={(e) => setF({ ...f, sourceUrl: e.target.value })} /></Field>
          <Field label="Date checked"><input className="field" type="date" required value={f.dateChecked} onChange={(e) => setF({ ...f, dateChecked: e.target.value })} /></Field>
        </div>
        <Field label="Public business description"><input className="field" value={f.publicDescription} onChange={(e) => setF({ ...f, publicDescription: e.target.value })} /></Field>
        <ErrorBox error={err} /><div className="btnrow"><button className="btn">Add prospect</button></div>
      </form>
      <div className="panel">
        <p className="sectiontitle">Account review</p>
        <p className="small muted">Hold a member or a whole firm for review. Held accounts cannot send introduction requests.</p>
        <div className="list">
          {acc?.firms.map((x) => <div key={x.id} className="listrow"><span>{x.name} <span className="small muted">firm</span></span><span className="row"><Status value={x.status} />
            {x.status === 'ACTIVE' ? <button className="textbtn danger" onClick={() => status('firms', x.id, 'REVIEW')}>Hold for review</button> : <button className="textbtn" onClick={() => status('firms', x.id, 'ACTIVE')}>Reactivate</button>}</span></div>)}
          {acc?.users.map((x) => <div key={x.id} className="listrow"><span>{x.displayName} <span className="small muted">{x.email} · {x.authProvider.toLowerCase()}</span></span><span className="row"><Status value={x.status} />
            {x.status === 'ACTIVE' ? <button className="textbtn danger" onClick={() => status('users', x.id, 'REVIEW')}>Hold for review</button> : <button className="textbtn" onClick={() => status('users', x.id, 'ACTIVE')}>Reactivate</button>}</span></div>)}
        </div>
      </div>
    </div>
  );
}
export default function Page() { return <><PageHead eyebrow="Admin" title="Prospects and accounts" /><AdminOnly><Prospects /></AdminOnly></>; }
