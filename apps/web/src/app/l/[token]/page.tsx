'use client';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, apiUrl, useApi } from '@/lib/api';
import { Empty, Field, Loading, Stars, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { fmtDate, fmtTime, fromLocalInput, toLocalInput } from '@/lib/format';
import { byDay, ITEM_TYPES, type AgendaItem } from '@/lib/visits';

interface LinkView {
  audience: 'PARTNER' | 'GUEST'; expiresAt: string; visit: { title: string; startDate: string; endDate: string; status: string; purpose?: string | null };
  partner: { name: string } | null; guest: { name: string } | null; guests: { name: string; organization: string; role: string | null }[];
  items: AgendaItem[]; documents: { id: string; originalFilename: string; agendaItemId: string | null }[];
  feedback: { agendaItemId: string | null; rating: number | null; comments: string | null; followUpNeeded: boolean; followUpNotes: string | null }[]; feedbackOpen: boolean;
}

function FeedbackForm({ token, itemId, existing, partner, onSaved }: { token: string; itemId: string | null; existing?: LinkView['feedback'][number]; partner: boolean; onSaved: (v: LinkView) => void }) {
  const [f, setF] = useState({ rating: existing?.rating ?? 0, comments: existing?.comments ?? '', followUpNeeded: existing?.followUpNeeded ?? false, followUpNotes: existing?.followUpNotes ?? '' });
  const toast = useToast();
  async function save() {
    try { onSaved(await api(`/link/${token}/feedback`, { method: 'POST', json: { agendaItemId: itemId, rating: f.rating || undefined, comments: f.comments || undefined, followUpNeeded: f.followUpNeeded, followUpNotes: f.followUpNotes || undefined } })); toast('Thank you, feedback saved.'); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="sidebox" style={{ marginTop: 8 }}>
      <div className="between"><span className="small">Your rating</span><Stars value={f.rating} onChange={(rating) => setF({ ...f, rating })} /></div>
      <Field label="Comments"><textarea className="field" style={{ minHeight: 60 }} value={f.comments} onChange={(e) => setF({ ...f, comments: e.target.value })} /></Field>
      {partner && <label className="check" style={{ marginTop: 8 }}><input type="checkbox" checked={f.followUpNeeded} onChange={(e) => setF({ ...f, followUpNeeded: e.target.checked })} /><span>Follow-up needed</span></label>}
      {partner && f.followUpNeeded && <Field label="What follow-up?"><input className="field" value={f.followUpNotes} onChange={(e) => setF({ ...f, followUpNotes: e.target.value })} /></Field>}
      <div className="btnrow" style={{ marginTop: 10 }}><button className="btn small" onClick={save}>{existing ? 'Update feedback' : 'Send feedback'}</button></div>
    </div>
  );
}

export default function LinkPage() {
  const { token } = useParams<{ token: string }>();
  const { data, error, setData } = useApi<LinkView>(`/link/${token}`);
  const toast = useToast();
  const [propose, setPropose] = useState<{ id: string; start: string; end: string; message: string } | null>(null);
  const [fbOpen, setFbOpen] = useState<string | null>(null);
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  const partner = data.audience === 'PARTNER';
  const run = async (path: string, json: unknown, msg: string) => { try { setData(await api(`/link/${token}${path}`, { method: 'POST', json })); toast(msg); } catch (e) { toast((e as Error).message, 'error'); } };
  async function upload(itemId: string, file?: File) {
    if (!file) return;
    const fd = new FormData(); fd.append('file', file); fd.append('agendaItemId', itemId);
    const r = await fetch(apiUrl(`/link/${token}/documents`), { method: 'POST', body: fd, credentials: 'include' });
    if (!r.ok) return toast((await r.json()).message ?? 'Upload failed', 'error');
    setData(await r.json()); toast('Uploaded. The coordinator can see it.');
  }
  async function download(id: string) { const r = await api<{ url: string }>(`/link/${token}/documents/${id}`); window.location.assign(r.url); }
  const fbFor = (itemId: string | null) => data.feedback.find((f) => f.agendaItemId === itemId);

  return (
    <div style={{ maxWidth: 860, margin: '0 auto' }}>
      <div className="linkbanner"><span className="badge" style={{ background: '#2d5a4d', color: '#d8edaa' }}>{partner ? 'Partner link' : 'Guest link'}</span>
        <b>{partner ? data.partner?.name : data.guest?.name}</b><span>{data.visit.title}</span>
        <span>{fmtDate(data.visit.startDate, { day: 'numeric', month: 'short', timeZone: 'UTC' })}–{fmtDate(data.visit.endDate, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</span>
        <span>Personal link · expires {fmtDate(data.expiresAt)}</span></div>
      <div className="panel">
        <h1 style={{ fontSize: 22 }}>{partner ? 'Your part of the programme' : 'Your Vilnius programme'}</h1>
        <p className="sub">{partner ? `Guest: ${data.guests.map((g) => `${g.name}${g.role ? `, ${g.role}` : ''}, ${g.organization}`).join('; ')}` : 'This programme updates automatically when a meeting is confirmed or moved.'}</p>
        {partner && data.visit.purpose && <p className="notice" style={{ marginTop: 12 }}>{data.visit.purpose}</p>}
        <div style={{ marginTop: 18 }}>
          {byDay(data.items).map(([day, items]) => (
            <div key={day} style={{ marginBottom: 16 }}>
              <h4 style={{ color: 'var(--green)', fontSize: 13, marginBottom: 8 }}>{day}</h4>
              {items.map((i) => (
                <div key={i.id} className={`slot ${i.status === 'CHANGE_REQUESTED' ? 'changed' : ''}`}>
                  <div className="time">{fmtTime(i.startsAt)}<br /><span className="muted">{fmtTime(i.endsAt)}</span></div>
                  <div>
                    <b style={{ fontFamily: 'var(--font-head)', fontSize: 13 }}>{i.title}</b>
                    <div className="small muted">{[ITEM_TYPES[i.type], !partner && i.partner?.name, i.location].filter(Boolean).join(' · ')}</div>
                    {i.notes && <div className="small">{i.notes}</div>}
                    {partner && ['SENT', 'PROPOSED', 'CONFIRMED', 'CHANGE_REQUESTED'].includes(i.status) && (
                      <div className="row" style={{ marginTop: 8 }}>
                        {i.status !== 'CONFIRMED' && <button className="btn small" onClick={() => run(`/items/${i.id}/confirm`, {}, 'Confirmed. The coordinator and guest see the update.')}>Confirm</button>}
                        <button className="btn small secondary" onClick={() => setPropose({ id: i.id, start: toLocalInput(i.startsAt), end: toLocalInput(i.endsAt), message: '' })}>Propose new time</button>
                        <button className="btn small danger" onClick={() => confirm('Decline this slot?') && run(`/items/${i.id}/decline`, {}, 'Declined. The coordinator is notified.')}>Decline</button>
                        <label className="btn small secondary" style={{ cursor: 'pointer' }}>Upload material<input type="file" hidden onChange={(e) => upload(i.id, e.target.files?.[0])} /></label>
                      </div>)}
                    {propose?.id === i.id && (
                      <div className="sidebox" style={{ marginTop: 8 }}>
                        <div className="formgrid"><Field label="New start"><input className="field" type="datetime-local" value={propose.start} onChange={(e) => setPropose({ ...propose, start: e.target.value })} /></Field>
                          <Field label="New end"><input className="field" type="datetime-local" value={propose.end} onChange={(e) => setPropose({ ...propose, end: e.target.value })} /></Field></div>
                        <Field label="Message to the coordinator"><input className="field" value={propose.message} onChange={(e) => setPropose({ ...propose, message: e.target.value })} /></Field>
                        <div className="btnrow"><button className="btn small" onClick={async () => { await run(`/items/${i.id}/propose`, { startsAt: fromLocalInput(propose.start), endsAt: fromLocalInput(propose.end), message: propose.message || undefined }, 'Proposal sent to the coordinator.'); setPropose(null); }}>Send proposal</button>
                          <button className="btn small secondary" onClick={() => setPropose(null)}>Cancel</button></div>
                      </div>)}
                    {data.feedbackOpen && ['MEETING', 'SITE_VISIT', 'EVENT'].includes(i.type) && i.status === 'CONFIRMED' && (
                      fbOpen === i.id ? <FeedbackForm token={token} itemId={i.id} existing={fbFor(i.id)} partner={partner} onSaved={(v) => { setData(v); setFbOpen(null); }} />
                        : <button className="textbtn" style={{ marginTop: 6 }} onClick={() => setFbOpen(i.id)}>{fbFor(i.id) ? `Your rating: ${fbFor(i.id)!.rating ?? '–'}/5 · edit` : 'Rate this meeting'}</button>)}
                  </div>
                  <Status value={i.status} text={i.status === 'CONFIRMED' ? 'Confirmed' : partner ? undefined : 'To be confirmed'} />
                </div>
              ))}
            </div>
          ))}
          {!data.items.length && <Empty>Nothing scheduled yet.</Empty>}
        </div>
        {data.documents.length > 0 && <><p className="sectiontitle">Documents</p><div className="list">{data.documents.map((d) => <div key={d.id} className="listrow"><button className="textbtn" onClick={() => download(d.id)}>{d.originalFilename}</button></div>)}</div></>}
        {!partner && data.feedbackOpen && (
          <div style={{ marginTop: 18 }}><p className="sectiontitle">Overall, how was your visit?</p><FeedbackForm token={token} itemId={null} existing={fbFor(null)} partner={false} onSaved={setData} /></div>)}
        <p className="small muted" style={{ marginTop: 18 }}>{partner ? 'You only see your own slots. Other partners’ meetings and the coordinator’s internal notes are not shared.' : 'Contact details of other participants are not shown here. Your coordinator can help with anything else.'}</p>
      </div>
    </div>
  );
}
