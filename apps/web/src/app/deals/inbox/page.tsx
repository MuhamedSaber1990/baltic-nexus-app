'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { PageHead, SignedIn, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { fmtDate, fmtDateTime, fmtTime } from '@/lib/format';
import { FOLLOW_UP } from '@/lib/deals';

interface Req { id: string; status: string; note: string | null; createdAt: string; expiresAt: string;
  startup: { id: string; companyName: string; hasPhone: boolean; hasLinkedin: boolean; hasDeck: boolean };
  investor: { name: string; firm: string; investorType: string; thesis: string | null };
  disclosure: Omit<Disc, 'deck'> | null; deckAccess: { status: string } | null }
interface Disc { companyName: boolean; website: boolean; contactEmail: boolean; contactPhone: boolean; linkedinCompanyUrl: boolean; deck: boolean; preferredFollowUp: string }
interface Inv { id: string; status: string; startup?: string; startsAt: string; endsAt: string; location: string | null; note: string | null; expiresAt: string; visit: { title: string; guests: { name: string; organization: string; role: string | null }[] } }

const FIELDS = [['companyName', 'Company name'], ['website', 'Website'], ['contactEmail', 'Company contact email'], ['contactPhone', 'Phone number'], ['linkedinCompanyUrl', 'LinkedIn company page'], ['deck', 'Pitch deck']] as const;

function Share({ r, onDone }: { r: Req; onDone: () => void }) {
  const initial: Disc = r.disclosure
    ? { companyName: r.disclosure.companyName, website: r.disclosure.website, contactEmail: r.disclosure.contactEmail, contactPhone: r.disclosure.contactPhone, linkedinCompanyUrl: r.disclosure.linkedinCompanyUrl, preferredFollowUp: r.disclosure.preferredFollowUp, deck: r.deckAccess?.status === 'ACTIVE' }
    : { companyName: true, website: true, contactEmail: true, contactPhone: false, linkedinCompanyUrl: false, deck: false, preferredFollowUp: 'EMAIL' };
  const [d, setD] = useState<Disc>(initial);
  const toast = useToast();
  const unavailable = (k: string) => (k === 'contactPhone' && !r.startup.hasPhone) || (k === 'linkedinCompanyUrl' && !r.startup.hasLinkedin) || (k === 'deck' && !r.startup.hasDeck) || (k === 'deck' && r.deckAccess?.status === 'REVOKED');
  async function submit() {
    const body: Disc = { ...d };
    try { await api(`/inbox/${r.id}/${r.disclosure ? 'disclosure' : 'accept'}`, { method: r.disclosure ? 'PATCH' : 'POST', json: body }); toast(r.disclosure ? 'Sharing updated.' : `Accepted. ${r.investor.firm} can now see what you selected.`); onDone(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="sidebox" style={{ marginTop: 12 }}>
      <p className="small"><b>Choose what {r.investor.firm} can see.</b> Sharing applies only to this firm. Contact details already seen cannot be recalled; deck access can be revoked.</p>
      <div className="stack" style={{ gap: 8, marginTop: 10 }}>
        {FIELDS.map(([k, l]) => <label key={k} className="check"><input type="checkbox" disabled={unavailable(k)} checked={!!d[k]} onChange={(e) => setD({ ...d, [k]: e.target.checked })} />
          <span>{l}{unavailable(k) && <small>{k === 'deck' && r.deckAccess?.status === 'REVOKED' ? 'Access was revoked and cannot be restored' : 'Not in your profile yet'}</small>}</span></label>)}
      </div>
      <label className="formlabel">Preferred next step</label>
      <select className="field" value={d.preferredFollowUp} onChange={(e) => setD({ ...d, preferredFollowUp: e.target.value })}>{Object.entries(FOLLOW_UP).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <div className="btnrow"><button className="btn small" onClick={submit}>{r.disclosure ? 'Update sharing' : 'Accept and share selected details'}</button></div>
    </div>
  );
}

function Inbox() {
  const { data: reqs, reload } = useApi<Req[]>('/inbox');
  const { data: invs, reload: reloadInv } = useApi<Inv[]>('/startup-invitations');
  const [open, setOpen] = useState<string>();
  const toast = useToast();
  async function decline(id: string) { await api(`/inbox/${id}/decline`, { method: 'POST' }); toast('Declined. Your identity stays hidden.'); reload(); }
  async function answer(id: string, d: 'accept' | 'decline') { try { await api(`/startup-invitations/${id}/${d}`, { method: 'POST' }); toast(d === 'accept' ? 'Meeting accepted. Your company name is now on the visit agenda.' : 'Declined.'); reloadInv(); } catch (e) { toast((e as Error).message, 'error'); } }
  return (
    <div className="stack">
      <div className="panel">
        <p className="sectiontitle">Introduction requests</p>
        {reqs?.length ? reqs.map((r) => (
          <div key={r.id} className="listrow" style={{ display: 'block' }}>
            <div className="between"><div><b>{r.investor.name}</b> <span className="small muted">· {r.investor.firm} · {r.investor.investorType} → {r.startup.companyName}</span></div><Status value={r.status} /></div>
            {r.note && <p className="small" style={{ borderLeft: '2px solid #c6d7bc', paddingLeft: 10, margin: '8px 0' }}>“{r.note}”</p>}
            {r.investor.thesis && <p className="small muted" style={{ margin: 0 }}>Thesis: {r.investor.thesis}</p>}
            <p className="small muted" style={{ margin: '4px 0 0' }}>Received {fmtDateTime(r.createdAt)}{r.status === 'PENDING' ? ` · expires ${fmtDate(r.expiresAt)}` : ''}. The investor’s contact details stay private.</p>
            {r.status === 'PENDING' && open !== r.id && <div className="btnrow" style={{ marginTop: 10 }}><button className="btn small" onClick={() => setOpen(r.id)}>Accept and choose what to share</button><button className="btn small danger" onClick={() => decline(r.id)}>Decline</button></div>}
            {r.status === 'ACCEPTED' && open !== r.id && <button className="textbtn" style={{ marginTop: 8 }} onClick={() => setOpen(r.id)}>Change what this firm can see</button>}
            {open === r.id && <Share r={r} onDone={() => { setOpen(undefined); reload(); }} />}
          </div>)) : <p className="small muted">No requests yet.</p>}
      </div>
      <div className="panel">
        <p className="sectiontitle">Visit meeting invitations</p>
        {invs?.length ? invs.map((i) => {
          const g = i.visit.guests[0];
          return (
            <div key={i.id} className="listrow" style={{ display: 'block' }}>
              <div className="between"><div><b>{g ? `${g.name}, ${g.organization}` : i.visit.title}</b> <span className="small muted">· for {i.startup}</span></div><Status value={i.status} /></div>
              <p className="small muted" style={{ margin: '4px 0' }}>{fmtDate(i.startsAt)} · {fmtTime(i.startsAt)}–{fmtTime(i.endsAt)}{i.location ? ` · ${i.location}` : ''}. Organized by Go Vilnius. Your name is shared only if you accept.</p>
              {i.note && <p className="small">“{i.note}”</p>}
              {i.status === 'PENDING' && <div className="btnrow" style={{ marginTop: 8 }}><button className="btn small" onClick={() => answer(i.id, 'accept')}>Accept meeting</button><button className="btn small danger" onClick={() => answer(i.id, 'decline')}>Decline</button></div>}
            </div>);
        }) : <p className="small muted">No visit invitations.</p>}
      </div>
    </div>
  );
}
export default function Page() { return <><PageHead eyebrow="Deal flow" title="Startup inbox" sub="Investor requests and visit meeting invitations for your startups." /><SignedIn what="your inbox"><Inbox /></SignedIn></>; }
