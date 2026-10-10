'use client';
import Link from 'next/link';
import { EventFeedback } from '@/components/event-feedback';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDateTime, label } from '@/lib/format';
import type { EventDetail } from '@/lib/events';
import { EventForm } from '@/components/event-form';
import { useToast } from '@/components/providers';
import { Empty, Field, Loading, PageHead, SignedIn, Status } from '@/components/ui';

interface Attendee { userId: string; name: string; email: string; accountType: string; headline: string | null; status: string; source: string; listed: boolean; checkedInAt: string | null; since: string }
interface Codes { total: number; used: number; items: { id: string; label: string | null; createdAt: string; usedAt: string | null; usedBy: string | null }[] }
interface Invite { id: string; email: string; status: string; createdAt: string; acceptedAt: string | null; expiresAt: string }

function Attendees({ id }: { id: string }) {
  const toast = useToast();
  const { data, reload } = useApi<Attendee[]>(`/events/${id}/attendees`);
  async function checkin(a: Attendee) {
    try { await api(`/events/${id}/checkin`, { method: 'POST', json: { userId: a.userId } }); toast(`${a.name} checked in.`); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  if (!data) return <Loading />;
  const csv = () => {
    const rows = [['Name', 'Email', 'Status', 'Listed', 'Checked in'], ...data.map((a) => [a.name, a.email, a.status, a.listed ? 'yes' : 'no', a.checkedInAt ?? ''])];
    const text = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    navigator.clipboard.writeText(text).then(() => toast('Attendee list copied as CSV.'), () => toast('Copy failed. Select the list instead.', 'error'));
  };
  return (
    <div className="panel">
      <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>Attendees ({data.length})</p><button className="btn small secondary" onClick={csv}>Copy as CSV</button></div>
      {data.length ? <div className="list" style={{ marginTop: 10 }}>{data.map((a) => (
        <div key={a.userId} className="listrow">
          <span style={{ minWidth: 0 }}><b>{a.name}</b> <span className="small muted">· {a.email}{a.headline ? ` · ${a.headline}` : ''}{!a.listed ? ' · hidden from guest list' : ''}</span></span>
          <span className="row"><Status value={a.status === 'WAITLISTED' ? 'PENDING' : a.status === 'CHECKED_IN' ? 'CONFIRMED' : 'SENT'} text={label(a.status)} />
            {a.status === 'REGISTERED' && <button className="textbtn" onClick={() => checkin(a)}>Check in</button>}</span>
        </div>))}</div> : <p className="small muted">No one has registered yet.</p>}
    </div>
  );
}

function Access({ id }: { id: string }) {
  const toast = useToast();
  const { data: codes, reload: reloadCodes } = useApi<Codes>(`/events/${id}/codes`);
  const { data: invites, reload: reloadInvites } = useApi<Invite[]>(`/events/${id}/invites`);
  const [count, setCount] = useState(10);
  const [labelText, setLabel] = useState('');
  const [fresh, setFresh] = useState<string[]>();
  const [emails, setEmails] = useState('');
  const [message, setMessage] = useState('');
  async function make() {
    try { const r = await api<{ codes: string[] }>(`/events/${id}/codes`, { method: 'POST', json: { count, label: labelText || undefined } }); setFresh(r.codes); reloadCodes(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  async function invite() {
    const list = emails.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    try { const r = await api<{ sent: number; skipped: number }>(`/events/${id}/invites`, { method: 'POST', json: { emails: list, message: message || undefined } });
      toast(`${r.sent} invitation${r.sent === 1 ? '' : 's'} sent${r.skipped ? `, ${r.skipped} already invited` : ''}.`); setEmails(''); reloadInvites(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="stack">
      <div className="panel">
        <p className="sectiontitle">Invite by email</p>
        <Field label="Email addresses" hint="Separate with commas or new lines. People without an account sign up from the invitation."><textarea id="inv-emails" className="field" value={emails} onChange={(e) => setEmails(e.target.value)} /></Field>
        <Field label="Personal note (optional)"><input id="inv-message" className="field" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        <div className="btnrow"><button className="btn small" disabled={!emails.trim()} onClick={invite}>Send invitations</button></div>
        {!!invites?.length && <div className="list" style={{ marginTop: 10 }}>{invites.map((i) => (
          <div key={i.id} className="listrow"><span className="small">{i.email}</span><Status value={i.status} /></div>))}</div>}
      </div>
      <div className="panel">
        <p className="sectiontitle">Single-use access codes</p>
        <p className="small muted">Each code admits one person. Hand them out at partner offices or in newsletters. Codes are shown only once.</p>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <input id="code-count" className="field" type="number" min={1} max={200} style={{ maxWidth: 100 }} value={count} onChange={(e) => setCount(Number(e.target.value) || 1)} aria-label="How many codes" />
          <input id="code-label" className="field" style={{ maxWidth: 220 }} placeholder="Label, e.g. Partners" value={labelText} onChange={(e) => setLabel(e.target.value)} aria-label="Label" />
          <button className="btn small" onClick={make}>Make codes</button>
        </div>
        {fresh && <div className="notice" style={{ marginTop: 10 }}>
          <b>Copy these now; they won’t be shown again.</b>
          <pre id="fresh-codes" style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', margin: '8px 0' }}>{fresh.join('\n')}</pre>
          <button className="btn small secondary" onClick={() => navigator.clipboard.writeText(fresh.join('\n')).then(() => toast('Codes copied.'), () => toast('Copy failed. Select the codes instead.', 'error'))}>Copy codes</button>
        </div>}
        {codes && <p className="small muted" style={{ margin: '10px 0 0' }}>{codes.used} of {codes.total} codes used{codes.items.filter((c) => c.usedBy).slice(0, 5).map((c) => ` · ${c.usedBy}`).join('')}</p>}
      </div>
    </div>
  );
}

function Manage() {
  const { id } = useParams<{ id: string }>();
  const { data: e, error, reload } = useApi<EventDetail>(`/events/${id}`);
  const toast = useToast();
  const [confirm, setConfirm] = useState('');
  if (error) return <Empty>{error.message}</Empty>;
  if (!e) return <Loading />;
  if (!e.isOrganizer || e.origin !== 'NATIVE') return <Empty>Only this event’s organizers can manage it.</Empty>;
  async function cancel() {
    try { const r = await api<{ notified: number }>(`/events/${id}/cancel`, { method: 'POST' }); toast(`Cancelled. ${r.notified} people were told.`); reload(); } catch (x) { toast((x as Error).message, 'error'); }
  }
  return (
    <>
      <PageHead eyebrow={`Manage event · ${fmtDateTime(e.startsAt)}`} title={e.title}
        actions={<><Status value={e.status} /><Link className="btn small secondary" href={`/events/${id}`}>View page</Link><Link className="btn small" href={`/events/${id}/checkin`}>Check-in</Link></>} />
      <div className="metrics" style={{ marginBottom: 16 }}>
        <div className="metric"><span>Registered</span><strong>{e.attendance.registered}{e.capacity ? ` / ${e.capacity}` : ''}</strong></div>
        <div className="metric"><span>Waitlist</span><strong>{e.attendance.waitlisted}</strong></div>
        <div className="metric"><span>Checked in</span><strong>{e.attendance.checkedIn}</strong></div>
      </div>
      <div className="grid2">
        <div className="stack">
          <Attendees id={id} />
          <div className="panel"><p className="sectiontitle">Event details</p>
            <EventForm editing initial={{ ...e, summary: e.summary ?? '', venueName: e.venueName ?? '', address: e.address ?? '', endsAt: e.endsAt ?? undefined }} submitLabel="Save changes"
              onSubmit={async (v) => { await api(`/events/${id}/manage`, { method: 'PATCH', json: v }); toast('Saved.'); reload(); }} /></div>
        </div>
        <div className="stack">
          <EventFeedback id={id} />
          {!e.cancelledAt && <Access id={id} />}
          {!e.cancelledAt && <div className="panel"><p className="sectiontitle">Cancel the event</p>
            <p className="small muted">Everyone registered or waitlisted gets an email. This cannot be undone.</p>
            <Field label="Type CANCEL to confirm"><input id="cancel-confirm" className="field" value={confirm} onChange={(x) => setConfirm(x.target.value)} /></Field>
            <div className="btnrow"><button className="btn danger small" disabled={confirm !== 'CANCEL'} onClick={cancel}>Cancel event</button></div></div>}
        </div>
      </div>
    </>
  );
}

export default function Page() { return <SignedIn what="this event"><Manage /></SignedIn>; }
