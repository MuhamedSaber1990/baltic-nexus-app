'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, apiUrl, useApi } from '@/lib/api';
import { ErrorBox, Field, Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { AnonCard } from '@/components/anon-card';
import { emptyOpp, OppFields, oppPayload, ProfileFields, profilePayload, type OppForm, type ProfileForm } from '@/components/startup-form';
import { useSession, useToast } from '@/components/providers';
import { fmtDateTime } from '@/lib/format';
import type { Card } from '@/lib/deals';

interface Startup {
  id: string; companyName: string; shortSummary: string; fullDescription: string; website: string; linkedinCompanyUrl: string | null; contactPhone: string | null; companyContactEmail: string;
  incorporationCountry: string; headquartersCountry: string; primarySector: string; sectorTags: string[]; visibilityStatus: string; optedInAt: string | null;
  opportunity: Record<string, unknown> | null; deck: { originalFilename: string; version: number; uploadedAt: string; sizeBytes: number } | null; preview: Card; identifyingWarnings: string[];
}

const toForm = (s: Startup): ProfileForm => ({ companyName: s.companyName, shortSummary: s.shortSummary, fullDescription: s.fullDescription, website: s.website, linkedinCompanyUrl: s.linkedinCompanyUrl ?? '',
  contactPhone: s.contactPhone ?? '', companyContactEmail: s.companyContactEmail, incorporationCountry: s.incorporationCountry, headquartersCountry: s.headquartersCountry, primarySector: s.primarySector, sectorTags: s.sectorTags });
const toOpp = (o: Record<string, unknown> | null): OppForm => !o ? emptyOpp : Object.fromEntries(Object.keys(emptyOpp).map((k) => [k, o[k] == null ? (k === 'amountMode' ? 'EXACT' : '') : String(o[k])])) as unknown as OppForm;

function Editor() {
  const { id } = useParams<{ id: string }>();
  const { data: s, setData, error } = useApi<Startup>(`/startups/${id}`);
  if (error) return <ErrorBox error={error} />;
  if (!s) return <Loading />;
  return <EditorForm key={s.id} s={s} setData={setData} />;
}

function EditorForm({ s, setData }: { s: Startup; setData: (s: Startup) => void }) {
  const id = s.id;
  const { refresh } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [p, setP] = useState<ProfileForm>(() => toForm(s));
  const [o, setO] = useState<OppForm>(() => toOpp(s.opportunity));
  const [err, setErr] = useState<Error>();
  const [confirmed, setConfirmed] = useState(false);
  const [transferTo, setTransferTo] = useState('');

  const call = async (fn: () => Promise<Startup>, msg: string) => { setErr(undefined); try { setData(await fn()); toast(msg); refresh(); } catch (x) { setErr(x as Error); } };
  const save = () => call(async () => { await api(`/startups/${id}`, { method: 'PATCH', json: profilePayload(p) }); return api(`/startups/${id}/opportunity`, { method: 'PUT', json: oppPayload(o) }); }, 'Saved. Changes appear immediately, subject to each investor’s disclosure settings.');
  async function uploadDeck(file?: File) {
    if (!file) return;
    const fd = new FormData(); fd.append('file', file);
    const r = await fetch(apiUrl(`/startups/${id}/deck`), { method: 'POST', body: fd, credentials: 'include' });
    const j = await r.json(); if (!r.ok) return toast(j.message ?? 'Upload failed', 'error');
    setData(j); toast(`Deck version ${j.deck.version} uploaded. Investors with access now get this version.`);
  }
  async function transfer() {
    try { await api(`/startups/${id}/transfer`, { method: 'POST', json: { email: transferTo } }); toast('Ownership transferred.'); await refresh(); router.push('/deals/startups'); }
    catch (x) { toast((x as Error).message, 'error'); }
  }
  const active = s.visibilityStatus === 'ACTIVE';
  return (
    <>
      <PageHead eyebrow="Startup profile" title={s.companyName} sub={active ? `In investor discovery since ${fmtDateTime(s.optedInAt!)}` : 'Not visible to investors'}
        actions={<><Status value={s.visibilityStatus} text={active ? 'In discovery' : undefined} /><Link className="btn small secondary" href="/deals/inbox">Request inbox</Link></>} />
      <div className="grid2 wide">
        <div className="panel">
          <p className="sectiontitle">Company</p><ProfileFields p={p} set={setP} />
          <p className="sectiontitle" style={{ marginTop: 20 }}>Fundraising</p><OppFields o={o} set={setO} />
          <ErrorBox error={err} />
          <div className="btnrow"><button className="btn" onClick={save}>Save changes</button></div>
        </div>
        <div>
          <div className="sidebox"><h4>What investors see</h4><p className="small muted">Your anonymous card. Name, website, contacts and deck stay hidden.</p>
            <div style={{ marginTop: 10 }}><AnonCard c={s.preview} /></div>
            {s.identifyingWarnings.length > 0 && <div className="notice warn" style={{ marginTop: 10 }}>{s.identifyingWarnings.join(' ')}</div>}
          </div>
          <div className="sidebox"><h4>Discovery</h4>
            {!active ? <>
              <label className="check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /><span>I confirm this profile is accurate and the card above does not identify us.</span></label>
              <div className="btnrow"><button className="btn small" disabled={!confirmed} onClick={() => call(() => api(`/startups/${id}/opt-in`, { method: 'POST', json: { confirmed: true } }), 'You are now in investor discovery.')}>Opt in to discovery</button></div>
            </> : <>
              <p className="small muted">Pausing closes pending requests and stops new ones. Accepted introductions and shared details stay as agreed.</p>
              <div className="btnrow"><button className="btn small secondary" onClick={() => confirm('Pause your listing? Pending requests will be closed.') && call(() => api(`/startups/${id}/pause`, { method: 'POST' }), 'Listing paused.')}>Pause listing</button></div>
            </>}
          </div>
          <div className="sidebox"><h4>Pitch deck</h4>
            {s.deck ? <p className="small">{s.deck.originalFilename} · version {s.deck.version} · {Math.round(s.deck.sizeBytes / 1024)} KB</p> : <p className="small muted">No deck yet.</p>}
            <label className="btn small secondary" style={{ cursor: 'pointer' }}>{s.deck ? 'Replace deck' : 'Upload deck'} (PDF, max 25 MB)<input type="file" accept="application/pdf" hidden onChange={(e) => uploadDeck(e.target.files?.[0])} /></label>
            <p className="small muted" style={{ marginTop: 8 }}>Private storage. Only investors you choose can download it; you can revoke access at any time.</p>
          </div>
          <div className="sidebox"><h4>Transfer ownership</h4>
            <Field label="New owner's verified email"><input className="field" type="email" value={transferTo} onChange={(e) => setTransferTo(e.target.value)} /></Field>
            <div className="btnrow"><button className="btn small danger" disabled={!transferTo} onClick={() => confirm('Transfer this profile? You will lose access.') && transfer()}>Transfer</button></div>
          </div>
        </div>
      </div>
    </>
  );
}
export default function Page() { return <SignedIn what="this profile"><Editor /></SignedIn>; }
