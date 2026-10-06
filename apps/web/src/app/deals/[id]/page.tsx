'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { ErrorBox, Field, Loading, Status } from '@/components/ui';
import { useSession, useToast } from '@/components/providers';
import { amountText } from '@/components/anon-card';
import { COUNTRIES, SECTORS, STAGES, type Card } from '@/lib/deals';

export default function Opportunity() {
  const { id } = useParams<{ id: string }>();
  const { data: c, error, reload } = useApi<Card & { myRequest: { id: string; status: string } | null }>(`/discover/${id}`);
  const { me } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<Error>();
  if (error) return <ErrorBox error={error} />;
  if (!c) return <Loading />;
  async function send() {
    setErr(undefined);
    try { await api(`/discover/${id}/request`, { method: 'POST', json: { note: note || undefined } }); toast('Request sent. The startup decides whether to connect.'); setOpen(false); reload(); }
    catch (e) { setErr(e as Error); }
  }
  const canRequest = !c.myRequest || ['DECLINED', 'EXPIRED', 'CLOSED_BY_STARTUP'].includes(c.myRequest.status);
  return (
    <div className="grid2">
      <div className="panel">
        <div className="eyebrow">Anonymous opportunity · {COUNTRIES[c.headquartersCountry]}</div>
        <h1 style={{ fontSize: 22, margin: '6px 0 10px' }}>{c.shortSummary}</h1>
        <div className="tags"><span className="tag">{SECTORS[c.primarySector]}</span>{c.sectorTags.map((t) => <span key={t} className="tag">{SECTORS[t]}</span>)}{c.stage && <span className="tag">{STAGES[c.stage]}</span>}</div>
        <div className="metrics" style={{ margin: '18px 0' }}>
          <div className="metric"><span>Raise</span><strong>{amountText(c)}</strong></div>
          <div className="metric"><span>Stage</span><strong>{c.stage ? STAGES[c.stage] : '–'}</strong></div>
          <div className="metric"><span>Incorporated · HQ</span><strong>{COUNTRIES[c.incorporationCountry]} · {COUNTRIES[c.headquartersCountry]}</strong></div>
          {c.plannedUseOfFunds && <div className="metric"><span>Use of funds</span><strong>{c.plannedUseOfFunds}</strong></div>}
        </div>
        {c.traction && <><p className="sectiontitle">Traction</p><p className="muted">{c.traction.summary}{c.traction.metricValue ? ` · ${c.traction.metricLabel}: ${c.traction.metricValue}${c.traction.period ? ` (${c.traction.period})` : ''}` : ''} <span className="badge">{c.traction.verified ? 'Checked' : 'Startup-reported'}</span></p></>}
        {c.myRequest && <p className="notice">Your firm’s request: <Status value={c.myRequest.status} /> {c.myRequest.status === 'ACCEPTED' && <Link href={`/deals/requests/${c.myRequest.id}`}>Open the introduction</Link>}</p>}
        {canRequest && (!open ? <div className="btnrow"><button className="btn" onClick={() => (me?.user ? setOpen(true) : router.push(`/login?returnTo=/deals/${id}`))}>Request an introduction</button><Link className="btn secondary" href="/deals">Back to results</Link></div> : (
          <div className="sidebox" style={{ marginTop: 16 }}>
            <p className="small">The startup sees your name, your firm and investor type, and this note. Your email and phone stay private.</p>
            <Field label="Note to the startup (optional)"><textarea className="field" maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why you are interested and what you would like to discuss." /></Field>
            <ErrorBox error={err} />
            <div className="btnrow"><button className="btn" onClick={send}>Send introduction request</button><button className="btn secondary" onClick={() => setOpen(false)}>Cancel</button></div>
          </div>))}
      </div>
      <div>
        <div className="sidebox"><h4>Identity is protected</h4><p className="small muted">Company name, website, contacts and pitch deck stay hidden unless the startup accepts and chooses to share them with your firm.</p></div>
        <div className="sidebox"><h4>Fair use</h4><p className="small muted">Each firm can send three new requests per day (Vilnius time). Unanswered requests expire after 14 days.</p></div>
      </div>
    </div>
  );
}
