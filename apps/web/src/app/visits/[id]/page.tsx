'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, apiUrl, useApi } from '@/lib/api';
import { ErrorBox, Field, Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { fmtDate, fmtDateTime, fmtTime, fromLocalInput, label } from '@/lib/format';
import { byDay, ITEM_TYPES, SECTORS, STAGES, visitDays, type AgendaItem } from '@/lib/visits';

interface Visit {
  id: string; title: string; status: string; purpose: string | null; startDate: string; endDate: string; guestType: string; interestSectors: string[]; interestStages: string[];
  guests: { id: string; name: string; organization: string; role: string | null; email: string; phone: string | null }[];
  agendaItems: AgendaItem[];
  accessLinks: { id: string; audience: string; partner?: string; guest?: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null }[];
  documents: { id: string; originalFilename: string; visibility: string; sizeBytes: number; uploadedAt: string; agendaItemId: string | null }[];
  history: { id: string; actor: string; action: string; detail: { item?: string; partner?: string } | null; createdAt: string }[];
}
interface Suggestions {
  startups: { id: string; shortSummary: string; primarySector: string; headquartersCountry: string; stage: string | null; fundraising: boolean; invited: boolean }[];
  events: { id: string; title: string; startsAt: string; endsAt: string | null; venueName: string | null; onAgenda: boolean }[];
  partners: { id: string; name: string; type: string; contacts: { id: string; name: string; role: string | null }[]; onAgenda: boolean }[];
}

const NEXT: Record<string, { to: string; label: string }[]> = {
  INTAKE: [{ to: 'PLANNING', label: 'Start planning' }], PLANNING: [{ to: 'CONFIRMED', label: 'Mark programme confirmed' }],
  CONFIRMED: [{ to: 'IN_PROGRESS', label: 'Visit started' }, { to: 'PLANNING', label: 'Back to planning' }], IN_PROGRESS: [{ to: 'COMPLETED', label: 'Visit completed' }],
};

function SlotTimes({ day, onDay, start, end, set, days }: { day: string; onDay: (d: string) => void; start: string; end: string; set: (k: 'start' | 'end', v: string) => void; days: string[] }) {
  return (
    <div className="formgrid three">
      <Field label="Day"><select className="field" value={day} onChange={(e) => onDay(e.target.value)}>{days.map((d) => <option key={d} value={d}>{fmtDate(d + 'T12:00:00Z')}</option>)}</select></Field>
      <Field label="Start"><input className="field" type="time" value={start} onChange={(e) => set('start', e.target.value)} /></Field>
      <Field label="End"><input className="field" type="time" value={end} onChange={(e) => set('end', e.target.value)} /></Field>
    </div>
  );
}

function Builder() {
  const { id } = useParams<{ id: string }>();
  const { data: v, reload, error } = useApi<Visit>(`/visits/${id}`);
  const { data: sug, reload: reloadSug } = useApi<Suggestions>(`/visits/${id}/suggestions`);
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [item, setItem] = useState({ day: '', start: '10:00', end: '11:00', type: 'MEETING', title: '', partnerOrganizationId: '', location: '', notes: '', internalNotes: '' });
  const [inv, setInv] = useState<{ startupId?: string; off?: boolean; name: string; email: string; day: string; start: string; end: string; note: string } | null>(null);
  const [lastLink, setLastLink] = useState<{ who: string; url: string }>();
  const [doc, setDoc] = useState<{ file?: File; visibility: string; agendaItemId: string }>({ visibility: 'GUEST', agendaItemId: '' });
  const [err, setErr] = useState<Error>();

  if (error) return <ErrorBox error={error} />;
  if (!v) return <Loading />;
  const days = visitDays(v.startDate, v.endDate);
  const guest = v.guests[0];
  const refresh = () => { reload(); reloadSug(); };
  const act = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg); refresh(); } catch (e) { toast((e as Error).message, 'error'); } };
  const iso = (day: string, t: string) => fromLocalInput(`${day}T${t}`);

  async function addItem(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined);
    try {
      const day = item.day || days[0]!;
      await api(`/visits/${id}/items`, { method: 'POST', json: { type: item.type, title: item.title, startsAt: iso(day, item.start), endsAt: iso(day, item.end),
        partnerOrganizationId: item.partnerOrganizationId || undefined, location: item.location || undefined, notes: item.notes || undefined, internalNotes: item.internalNotes || undefined } });
      setAdding(false); setItem({ ...item, title: '', notes: '', internalNotes: '' }); toast('Added to the agenda.'); refresh();
    } catch (x) { setErr(x as Error); }
  }
  async function sendInvite() {
    if (!inv) return;
    const day = inv.day || days[0]!;
    try {
      const r = await api<{ demoLink?: string }>(`/visits/${id}/invitations`, { method: 'POST', json: inv.off
        ? { inviteeCompanyName: inv.name, inviteeEmail: inv.email, startsAt: iso(day, inv.start), endsAt: iso(day, inv.end), note: inv.note || undefined }
        : { startupProfileId: inv.startupId, startsAt: iso(day, inv.start), endsAt: iso(day, inv.end), note: inv.note || undefined } });
      if (r.demoLink) setLastLink({ who: `${inv.name} (startup invitation)`, url: r.demoLink });
      setInv(null); toast('Invitation sent. The startup decides; its name stays hidden from partners and the guest until it accepts.'); refresh();
    } catch (x) { toast((x as Error).message, 'error'); }
  }
  async function link(audience: 'PARTNER' | 'GUEST', partnerOrganizationId?: string, who?: string) {
    try {
      const r = await api<{ demoLink?: string }>(`/visits/${id}/links`, { method: 'POST', json: { audience, partnerOrganizationId } });
      if (r.demoLink) setLastLink({ who: who ?? audience, url: r.demoLink });
      toast(`Link emailed to ${who}.`); refresh();
    } catch (x) { toast((x as Error).message, 'error'); }
  }
  async function upload() {
    if (!doc.file) return toast('Choose a file first.', 'error');
    const fd = new FormData(); fd.append('file', doc.file); fd.append('visibility', doc.visibility); if (doc.agendaItemId) fd.append('agendaItemId', doc.agendaItemId);
    const res = await fetch(apiUrl(`/visits/${id}/documents`), { method: 'POST', body: fd, credentials: 'include' });
    if (!res.ok) return toast((await res.json()).message ?? 'Upload failed', 'error');
    setDoc({ ...doc, file: undefined }); toast('Uploaded.'); reload();
  }
  async function download(docId: string) { const r = await api<{ url: string }>(`/visits/${id}/documents/${docId}`); window.location.assign(r.url); }

  const partnersOnAgenda = (sug?.partners ?? []).filter((p) => p.onAgenda);
  return (
    <>
      <PageHead eyebrow={`${label(v.guestType)} visit · ${fmtDate(v.startDate, { day: 'numeric', month: 'short', timeZone: 'UTC' })}–${fmtDate(v.endDate, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`}
        title={guest ? `${guest.name} · ${guest.organization}` : v.title}
        sub={[guest?.role, guest?.email, guest?.phone && `phone ${guest.phone}`].filter(Boolean).join(' · ')}
        actions={<><Status value={v.status} />{(NEXT[v.status] ?? []).map((n) => <button key={n.to} className="btn small secondary" onClick={() => act(() => api(`/visits/${id}`, { method: 'PATCH', json: { status: n.to } }), `Visit is now ${label(n.to)}.`)}>{n.label}</button>)}
          <Link className="btn small" href={`/visits/${id}/report`}>Feedback and report</Link></>} />
      {v.purpose && <p className="notice" style={{ marginTop: -8, marginBottom: 18 }}><b>Purpose:</b> {v.purpose} · <b>Interests:</b> {v.interestSectors.map((s) => SECTORS[s]).join(', ') || 'none'}{v.interestStages.length ? ` · ${v.interestStages.map((s) => STAGES[s]).join(', ')}` : ''}</p>}

      <div className="grid2 wide">
        <div className="panel">
          {byDay(v.agendaItems.filter((i) => i.status !== 'CANCELLED')).map(([dayLabel, items]) => (
            <div key={dayLabel} style={{ marginBottom: 20 }}>
              <h4 style={{ color: 'var(--green)', fontSize: 13, marginBottom: 10 }}>{dayLabel}</h4>
              {items.map((i) => {
                const cr = i.changeRequests?.find((c) => c.status === 'PENDING');
                return (
                  <div key={i.id} className={`slot ${cr ? 'changed' : ''} ${i.invitation?.status === 'PENDING' ? 'pending' : ''}`}>
                    <div className="time">{fmtTime(i.startsAt)}<br /><span className="muted">{fmtTime(i.endsAt)}</span></div>
                    <div>
                      <b style={{ fontFamily: 'var(--font-head)', fontSize: 13 }}>{i.title}</b>
                      <div className="small muted">{[ITEM_TYPES[i.type], i.partner?.name, i.location].filter(Boolean).join(' · ')}</div>
                      {i.internalNotes && <div className="small" style={{ color: '#7a6a3a' }}>Internal: {i.internalNotes}</div>}
                      {i.invitation?.status === 'PENDING' && <div className="small muted">{i.startup?.offPlatform ? 'Invitation link sent. A free profile is offered; accepting never lists the company.' : 'Company name hidden until the startup accepts.'} Expires {fmtDateTime(i.invitation.expiresAt)}.</div>}
                      {cr && <div className="small" style={{ marginTop: 6 }}>Partner proposes <b>{fmtTime(cr.proposedStartsAt)}–{fmtTime(cr.proposedEndsAt)}</b>{cr.message ? `: “${cr.message}”` : ''}
                        <div className="row" style={{ marginTop: 6 }}><button className="textbtn" onClick={() => act(() => api(`/visits/${id}/change-requests/${cr.id}/accept`, { method: 'POST' }), 'Change accepted. Partner and guest views are updated.')}>Accept change</button>
                          <button className="textbtn danger" onClick={() => act(() => api(`/visits/${id}/change-requests/${cr.id}/reject`, { method: 'POST' }), 'Original time kept. The partner is notified.')}>Keep original time</button></div></div>}
                      <div className="row" style={{ marginTop: 6 }}>
                        {i.status === 'PROPOSED' && !i.partner && !i.invitation && <button className="textbtn" onClick={() => act(() => api(`/visits/${id}/items/${i.id}`, { method: 'PATCH', json: { status: 'CONFIRMED' } }), 'Confirmed.')}>Mark confirmed</button>}
                        <button className="textbtn danger" onClick={() => confirm('Cancel this agenda item?') && act(() => api(`/visits/${id}/items/${i.id}`, { method: 'DELETE' }), 'Cancelled.')}>Cancel</button>
                      </div>
                    </div>
                    <Status value={i.invitation?.status === 'PENDING' ? 'PENDING' : i.status} text={i.invitation?.status === 'PENDING' ? 'Awaiting startup' : undefined} />
                  </div>
                );
              })}
            </div>
          ))}
          {!v.agendaItems.length && <p className="muted">No agenda items yet. Add the first one below or pick from the suggestions.</p>}
          {!adding ? <button className="btn secondary" onClick={() => { setAdding(true); setItem({ ...item, day: days[0]! }); }}>+ Add agenda item</button> : (
            <form onSubmit={addItem} className="sidebox" style={{ marginTop: 10 }}>
              <SlotTimes day={item.day} onDay={(day) => setItem({ ...item, day })} start={item.start} end={item.end} set={(k, val) => setItem({ ...item, [k]: val })} days={days} />
              <div className="formgrid">
                <Field label="Type"><select className="field" value={item.type} onChange={(e) => setItem({ ...item, type: e.target.value })}>{Object.entries(ITEM_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                <Field label="Title"><input className="field" required value={item.title} onChange={(e) => setItem({ ...item, title: e.target.value })} /></Field>
                <Field label="Partner (optional)"><select className="field" value={item.partnerOrganizationId} onChange={(e) => setItem({ ...item, partnerOrganizationId: e.target.value })}><option value="">None (host team)</option>{sug?.partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
                <Field label="Location"><input className="field" value={item.location} onChange={(e) => setItem({ ...item, location: e.target.value })} /></Field>
              </div>
              <Field label="Note shared with partner and guest"><input className="field" value={item.notes} onChange={(e) => setItem({ ...item, notes: e.target.value })} /></Field>
              <Field label="Internal note (coordinators only)"><input className="field" value={item.internalNotes} onChange={(e) => setItem({ ...item, internalNotes: e.target.value })} /></Field>
              <ErrorBox error={err} />
              <div className="btnrow"><button className="btn small">Add</button><button type="button" className="btn small secondary" onClick={() => setAdding(false)}>Cancel</button></div>
            </form>
          )}
        </div>

        <div>
          <div className="sidebox"><h4>Suggested startups</h4><p className="small muted">Opted-in anonymous profiles matching the guest’s interests.</p>
            <div className="list">{sug?.startups.map((s) => (
              <div key={s.id} className="listrow"><div><b className="small">{s.shortSummary}</b><div className="small muted">{SECTORS[s.primarySector]} · {s.stage ? STAGES[s.stage] : ''} · {s.headquartersCountry}</div></div>
                {s.invited ? <span className="badge warn">Invited</span> : <button className="textbtn" onClick={() => setInv({ startupId: s.id, name: s.shortSummary, email: '', day: days[0]!, start: '14:00', end: '15:00', note: '' })}>Invite</button>}</div>))}
              {sug && !sug.startups.length && <p className="small muted">No matching opted-in startups yet.</p>}
            </div>
            <button className="textbtn" style={{ marginTop: 8 }} onClick={() => setInv({ off: true, name: '', email: '', day: days[0]!, start: '14:00', end: '15:00', note: '' })}>+ Invite a startup not on Baltic Nexus</button>
            {inv && (
              <div style={{ marginTop: 10 }}>
                {inv.off ? <><Field label="Company name"><input className="field" value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} /></Field>
                  <Field label="Business email"><input className="field" type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field></> : <p className="small"><b>{inv.name}</b></p>}
                <SlotTimes day={inv.day} onDay={(day) => setInv({ ...inv, day })} start={inv.start} end={inv.end} set={(k, val) => setInv({ ...inv, [k]: val })} days={days} />
                <Field label="Note to the startup"><input className="field" value={inv.note} onChange={(e) => setInv({ ...inv, note: e.target.value })} /></Field>
                <div className="btnrow"><button className="btn small" onClick={sendInvite}>Send invitation</button><button className="btn small secondary" onClick={() => setInv(null)}>Cancel</button></div>
              </div>
            )}
          </div>

          <div className="sidebox"><h4>Events during the visit</h4>
            <div className="list">{sug?.events.map((e) => (
              <div key={e.id} className="listrow"><div><b className="small">{e.title}</b><div className="small muted">{fmtDateTime(e.startsAt)}</div></div>
                {e.onAgenda ? <span className="badge">On agenda</span> : <button className="textbtn" onClick={() => act(() => api(`/visits/${id}/items`, { method: 'POST', json: { type: 'EVENT', title: e.title, eventId: e.id, startsAt: e.startsAt, endsAt: e.endsAt ?? new Date(new Date(e.startsAt).getTime() + 7200_000).toISOString(), location: e.venueName ?? undefined } }), 'Event added to the agenda.')}>Add</button>}</div>))}
              {sug && !sug.events.length && <p className="small muted">No published Vilnius events on these dates.</p>}</div>
          </div>

          <div className="sidebox"><h4>Partner and guest links</h4>
            <p className="small muted">Each link is personal and expires. Partners see only their own slots.</p>
            <div className="list">
              {partnersOnAgenda.map((p) => <div key={p.id} className="listrow"><span className="small">{p.name}</span><button className="textbtn" onClick={() => link('PARTNER', p.id, p.name)}>Send link</button></div>)}
              {guest && <div className="listrow"><span className="small">{guest.name} (guest)</span><button className="textbtn" onClick={() => link('GUEST', undefined, guest.name)}>Send link</button></div>}
            </div>
            {lastLink && <div className="notice" style={{ marginTop: 10, wordBreak: 'break-all' }}>Demo mode: link for {lastLink.who}<br /><a href={lastLink.url} target="_blank" rel="noopener noreferrer">{lastLink.url}</a></div>}
            {v.accessLinks.length > 0 && <details style={{ marginTop: 10 }}><summary className="small">Issued links ({v.accessLinks.length})</summary>
              <div className="list">{v.accessLinks.map((l) => <div key={l.id} className="listrow"><span className="small">{l.partner ?? l.guest} · {l.revokedAt ? 'revoked' : `expires ${fmtDate(l.expiresAt)}`}{l.lastUsedAt ? ' · opened' : ''}</span>
                {!l.revokedAt && <button className="textbtn danger" onClick={() => act(() => api(`/visits/${id}/links/${l.id}/revoke`, { method: 'POST' }), 'Link revoked.')}>Revoke</button>}</div>)}</div></details>}
          </div>

          <div className="sidebox"><h4>Documents</h4>
            <input type="file" className="field" onChange={(e) => setDoc({ ...doc, file: e.target.files?.[0] })} />
            <div className="row" style={{ marginTop: 8 }}>
              <select className="field" style={{ flex: 1 }} value={doc.visibility} onChange={(e) => setDoc({ ...doc, visibility: e.target.value })}><option value="GUEST">Guest</option><option value="PARTNERS">Partners</option><option value="INTERNAL">Internal only</option></select>
              <button className="btn small" onClick={upload}>Upload</button>
            </div>
            <div className="list" style={{ marginTop: 8 }}>{v.documents.map((d) => <div key={d.id} className="listrow"><button className="textbtn" onClick={() => download(d.id)}>{d.originalFilename}</button><span className="badge">{label(d.visibility)}</span></div>)}</div>
          </div>

          <div className="sidebox"><h4>History</h4>
            <div className="list">{v.history.slice(0, 12).map((h) => <div key={h.id} className="listrow small"><span>{label(h.action.replace('.', '_'))}{h.detail?.item ? ` · ${h.detail.item}` : ''}{h.detail?.partner ? ` · ${h.detail.partner}` : ''}</span><span className="muted">{fmtDateTime(h.createdAt)}</span></div>)}</div>
          </div>
        </div>
      </div>
    </>
  );
}

export default function Page() { return <SignedIn what="this visit"><Builder /></SignedIn>; }
