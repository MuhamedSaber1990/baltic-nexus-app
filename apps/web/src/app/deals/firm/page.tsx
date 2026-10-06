'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { Chips, ErrorBox, Field, Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { useSession, useToast } from '@/components/providers';
import { COUNTRIES, SECTORS, STAGES } from '@/lib/deals';
import { eur, fmtDate } from '@/lib/format';

interface Firm { role: string | null; requestsLeftToday?: number; firm: null | { id: string; name: string; investorType: string; focusCountries: string[]; focusSectors: string[]; focusStages: string[];
  checkSizeMinEur: number | null; checkSizeMaxEur: number | null; leadPreference: string | null; investmentThesis: string | null; status: string;
  memberships: { id: string; role: string; status: string; name?: string; email?: string; inviteExpiresAt: string | null }[] } }

function FirmPage() {
  const { data, reload } = useApi<Firm>('/firm');
  const { refresh } = useSession();
  const toast = useToast();
  const [f, setF] = useState({ name: '', investorType: '', focusCountries: ['LT', 'LV', 'EE'], focusSectors: [] as string[], focusStages: [] as string[], checkSizeMinEur: '', checkSizeMaxEur: '', leadPreference: '', investmentThesis: '' });
  const [invite, setInvite] = useState('');
  const [link, setLink] = useState<string>();
  const [err, setErr] = useState<Error>();
  if (!data) return <Loading />;

  if (!data.firm) {
    async function create(e: React.FormEvent) {
      e.preventDefault(); setErr(undefined);
      try { await api('/firm', { method: 'POST', json: { ...f, checkSizeMinEur: f.checkSizeMinEur ? Number(f.checkSizeMinEur) : null, checkSizeMaxEur: f.checkSizeMaxEur ? Number(f.checkSizeMaxEur) : null } }); await refresh(); reload(); toast('Firm created. You are its admin.'); }
      catch (x) { setErr(x as Error); }
    }
    return (
      <form className="panel" style={{ maxWidth: 820 }} onSubmit={create}>
        <p className="notice">Create your firm’s shared investor profile. You become its admin and can invite colleagues. Startups see your name, firm and investor type when you request an introduction; your email stays private.</p>
        <div className="formgrid">
          <Field label="Firm or investor name"><input className="field" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Investor type"><input className="field" required placeholder="Seed fund, angel, family office…" value={f.investorType} onChange={(e) => setF({ ...f, investorType: e.target.value })} /></Field>
          <Field label="Typical check from (EUR)"><input className="field" type="number" value={f.checkSizeMinEur} onChange={(e) => setF({ ...f, checkSizeMinEur: e.target.value })} /></Field>
          <Field label="Typical check to (EUR)"><input className="field" type="number" value={f.checkSizeMaxEur} onChange={(e) => setF({ ...f, checkSizeMaxEur: e.target.value })} /></Field>
          <Field label="Do you lead rounds?"><input className="field" placeholder="Leads or co-leads seed rounds" value={f.leadPreference} onChange={(e) => setF({ ...f, leadPreference: e.target.value })} /></Field>
        </div>
        <Field label="Short investment thesis"><textarea className="field" value={f.investmentThesis} onChange={(e) => setF({ ...f, investmentThesis: e.target.value })} /></Field>
        <span className="formlabel">Countries</span><Chips options={Object.keys(COUNTRIES)} labels={COUNTRIES} value={f.focusCountries} onChange={(focusCountries) => setF({ ...f, focusCountries })} />
        <span className="formlabel">Sectors</span><Chips options={Object.keys(SECTORS)} labels={SECTORS} value={f.focusSectors} onChange={(focusSectors) => setF({ ...f, focusSectors })} />
        <span className="formlabel">Stages</span><Chips options={Object.keys(STAGES)} labels={STAGES} value={f.focusStages} onChange={(focusStages) => setF({ ...f, focusStages })} />
        <ErrorBox error={err} /><div className="btnrow"><button className="btn">Create firm profile</button></div>
      </form>
    );
  }
  const firm = data.firm;
  async function sendInvite() {
    try { const r = await api<{ demoLink?: string }>('/firm/invitations', { method: 'POST', json: { email: invite } }); setLink(r.demoLink); setInvite(''); toast('Invitation sent. It expires in 30 days.'); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  async function remove(id: string) { await api(`/firm/members/${id}/remove`, { method: 'POST' }); toast('Member removed. They lose firm access immediately.'); reload(); }
  return (
    <div className="grid2">
      <div className="panel">
        <div className="between"><h2 style={{ fontSize: 20 }}>{firm.name}</h2><Status value={firm.status} /></div>
        <p className="muted">{firm.investorType}{firm.checkSizeMinEur ? ` · ${eur(firm.checkSizeMinEur)}–${eur(firm.checkSizeMaxEur)}` : ''}{firm.leadPreference ? ` · ${firm.leadPreference}` : ''}</p>
        {firm.investmentThesis && <p>{firm.investmentThesis}</p>}
        <div className="tags">{[...firm.focusCountries.map((c) => COUNTRIES[c]), ...firm.focusSectors.map((s) => SECTORS[s]), ...firm.focusStages.map((s) => STAGES[s])].map((t) => <span key={t} className="tag">{t}</span>)}</div>
        <p className="sectiontitle" style={{ marginTop: 20 }}>Members</p>
        <div className="list">{firm.memberships.map((m) => (
          <div key={m.id} className="listrow"><span>{m.name ?? m.email} {m.email && m.name ? <span className="small muted">· {m.email}</span> : null}</span>
            <span className="row"><span className="badge">{m.role === 'ADMIN' ? 'Admin' : 'Member'}</span><Status value={m.status} />{m.status === 'INVITED' && m.inviteExpiresAt && <span className="small muted">expires {fmtDate(m.inviteExpiresAt)}</span>}
              {data.role === 'ADMIN' && m.role !== 'ADMIN' && <button className="textbtn danger" onClick={() => remove(m.id)}>Remove</button>}</span></div>))}</div>
      </div>
      <div>
        <div className="sidebox"><h4>Today</h4><p className="small">{data.requestsLeftToday} of 3 new introduction requests left for your firm today (resets at midnight Vilnius time).</p></div>
        {data.role === 'ADMIN' && <div className="sidebox"><h4>Invite a colleague</h4>
          <Field label="Work email"><input className="field" type="email" value={invite} onChange={(e) => setInvite(e.target.value)} /></Field>
          <div className="btnrow"><button className="btn small" disabled={!invite} onClick={sendInvite}>Send invitation</button></div>
          {link && <p className="notice small" style={{ wordBreak: 'break-all', marginTop: 10 }}>Demo mode link: <a href={link}>{link}</a></p>}
        </div>}
      </div>
    </div>
  );
}
export default function Page() { return <><PageHead eyebrow="Deal flow" title="My investor firm" /><SignedIn what="your firm"><FirmPage /></SignedIn></>; }
