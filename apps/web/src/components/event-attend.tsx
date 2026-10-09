'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { EventDetail } from '@/lib/events';
import { useCan, useSession, useToast } from './providers';
import { Field, Status } from './ui';
import { TicketQr } from './ticket-qr';

function Ticket({ eventId }: { eventId: string }) {
  const { data } = useApi<{ code: string; status: string; checkedInAt: string | null }>(`/events/${eventId}/ticket`);
  if (!data) return null;
  return (
    <div style={{ textAlign: 'center' }}>
      <TicketQr code={data.code} />
      <p className="small muted" style={{ margin: 0 }}>{data.checkedInAt ? `Checked in ${fmtDateTime(data.checkedInAt)}` : 'Show this code at the door.'}</p>
    </div>
  );
}

/** Register, join the waitlist, say "I'm attending", use an access code or answer an invitation. */
export function EventAttend({ e, onChange }: { e: EventDetail; onChange: () => void }) {
  const { me } = useSession();
  const can = useCan();
  const toast = useToast();
  const path = usePathname();
  const [listed, setListed] = useState(true);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const native = e.origin === 'NATIVE';
  const ended = new Date(e.endsAt ?? e.startsAt) < new Date();
  const closed = !!e.registrationClosesAt && new Date(e.registrationClosesAt) < new Date();
  const left = e.capacity !== null ? Math.max(0, e.capacity - e.attendance.registered) : null;

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try { await fn(); toast(done); onChange(); } catch (x) { toast((x as Error).message, 'error'); } finally { setBusy(false); }
  }

  if (e.cancelledAt) return <div className="notice bad">This event was cancelled.</div>;
  if (!me?.user) return <Link className="btn" href={`/login?returnTo=${encodeURIComponent(path)}`}>Sign in to {native ? 'register' : 'mark that you attend'}</Link>;
  if (!me.user.onboarded) return <Link className="btn" href={`/onboarding?next=${encodeURIComponent(path)}`}>Finish your account setup to register</Link>;
  if (!can('events.register')) return null;

  if (e.mine) {
    const s = e.mine.status;
    return (
      <div className="stack">
        <div className="between"><b>{s === 'WAITLISTED' ? 'You are on the waitlist' : s === 'GOING' ? 'You are attending' : s === 'CHECKED_IN' ? 'You are checked in' : 'You are registered'}</b><Status value={s === 'WAITLISTED' ? 'PENDING' : 'CONFIRMED'} text={s === 'WAITLISTED' ? 'Waitlist' : 'Going'} /></div>
        {s === 'WAITLISTED' && <p className="small muted" style={{ margin: 0 }}>If a place opens up you are registered automatically and we email you.</p>}
        {(s === 'REGISTERED' || s === 'CHECKED_IN') && <Ticket eventId={e.id} />}
        <label className="check"><input type="checkbox" checked={e.mine.listed} disabled={busy}
          onChange={(x) => run(() => api(`/events/${e.id}/attendance`, { method: 'PATCH', json: { listed: x.target.checked } }), x.target.checked ? 'You are on the guest list.' : 'You are hidden from the guest list.')} />
          <span>Show me on the guest list</span></label>
        {!ended && s !== 'CHECKED_IN' && <button className="textbtn danger" disabled={busy} style={{ justifySelf: 'start' }}
          onClick={() => run(() => api(`/events/${e.id}/${native ? 'register' : 'attending'}`, { method: 'DELETE' }), native ? 'Registration cancelled.' : 'Removed from the guest list.')}>
          {native ? 'Cancel my registration' : 'I am not going after all'}</button>}
      </div>
    );
  }

  if (ended) return <p className="small muted">This event has ended.</p>;
  const listedBox = <label className="check"><input type="checkbox" checked={listed} onChange={(x) => setListed(x.target.checked)} /><span>Show me on the guest list so other attendees can connect</span></label>;

  if (!native) {
    return (
      <div className="stack">
        {e.canonicalUrl && <a className="btn" href={e.canonicalUrl} target="_blank" rel="noopener noreferrer">Get tickets on the organizer’s site ↗</a>}
        {listedBox}
        <button className="btn secondary" disabled={busy} onClick={() => run(() => api(`/events/${e.id}/attending`, { method: 'POST', json: { listed } }), 'Marked as attending.')}>I’m attending</button>
      </div>
    );
  }

  if (e.invited) {
    return (
      <div className="stack">
        <p className="small" style={{ margin: 0 }}>You are invited to this event.</p>
        {listedBox}
        <div className="btnrow">
          <button className="btn" disabled={busy} onClick={() => run(() => api(`/events/${e.id}/invitation/accept`, { method: 'POST' }), 'Accepted. See you there.')}>Accept invitation</button>
          <button className="btn secondary" disabled={busy} onClick={() => run(() => api(`/events/${e.id}/invitation/decline`, { method: 'POST' }), 'Declined.')}>Decline</button>
        </div>
      </div>
    );
  }

  if (e.visibility === 'PRIVATE' && !e.isOrganizer) return <AccessCode eventId={e.id} code={code} setCode={setCode} busy={busy} run={run} />;
  if (closed) return <p className="small muted">Registration has closed.</p>;
  const full = left === 0;
  return (
    <div className="stack">
      {left !== null && <p className="small muted" style={{ margin: 0 }}>{full ? (e.waitlistEnabled ? 'Full. You can join the waitlist.' : 'Full.') : `${left} of ${e.capacity} places left.`}</p>}
      {(!full || e.waitlistEnabled) && <>{listedBox}<button className="btn" disabled={busy} onClick={() => run(() => api(`/events/${e.id}/register`, { method: 'POST', json: { listed } }), full ? 'You are on the waitlist.' : 'Registered. Your ticket is ready.')}>{full ? 'Join the waitlist' : 'Register for free'}</button></>}
    </div>
  );
}

export function AccessCode({ eventId, code, setCode, busy, run }: { eventId: string; code: string; setCode: (v: string) => void; busy: boolean; run: (fn: () => Promise<unknown>, done: string) => Promise<void> }) {
  return (
    <div className="stack">
      <p className="small" style={{ margin: 0 }}>This is a private event. Enter the access code you received.</p>
      <Field label="Access code"><input id="access-code" className="field" value={code} onChange={(x) => setCode(x.target.value.toUpperCase())} placeholder="ABCDE-FGHJK" style={{ letterSpacing: '0.12em' }} /></Field>
      <button className="btn" disabled={busy || code.replace(/[^0-9A-Z]/g, '').length < 10} onClick={() => run(() => api(`/events/${eventId}/redeem`, { method: 'POST', json: { code } }), 'Code accepted. You are registered.')}>Use code</button>
    </div>
  );
}
