'use client';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { fromLocalInput } from '@/lib/format';
import { useToast } from './providers';
import { ErrorBox, Field } from './ui';

/** Propose a 1-on-1 meeting to a connection. */
export function MeetingForm({ inviteeId, name, onDone }: { inviteeId: string; name: string; onDone?: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ start: '', minutes: 30, mode: 'IN_PERSON', location: '', onlineUrl: '', note: '' });
  const [err, setErr] = useState<Error>();
  const [busy, setBusy] = useState(false);
  if (!open) return <button className="btn small secondary" onClick={() => setOpen(true)}>Propose a meeting</button>;
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(undefined); setBusy(true);
    try {
      const startsAt = fromLocalInput(v.start);
      const endsAt = new Date(new Date(startsAt).getTime() + v.minutes * 60_000).toISOString();
      const r = await api<{ warnings: { youAreBusy: boolean; theyAreBusy: boolean } }>('/meetings', { method: 'POST', json: {
        inviteeId, startsAt, endsAt, mode: v.mode, location: v.mode === 'IN_PERSON' ? v.location || null : null, onlineUrl: v.mode === 'ONLINE' ? v.onlineUrl || null : null, note: v.note || null } });
      toast(r.warnings.theyAreBusy ? `Sent. ${name} already has something at that time, so they may suggest another.` : r.warnings.youAreBusy ? 'Sent. Note: you already have something at that time.' : `Meeting proposed to ${name}.`);
      setOpen(false); onDone?.();
    } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="stack panel" style={{ margin: 0 }}>
      <b>Meet {name}</b>
      <div className="formgrid">
        <Field label="When (Vilnius time)"><input id="mt-start" className="field" type="datetime-local" required value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} /></Field>
        <Field label="Length"><select id="mt-len" className="field" value={v.minutes} onChange={(e) => setV({ ...v, minutes: Number(e.target.value) })}>{[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></Field>
        <Field label="Where"><select id="mt-mode" className="field" value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value })}><option value="IN_PERSON">In person</option><option value="ONLINE">Video call</option></select></Field>
        {v.mode === 'IN_PERSON' ? <Field label="Place"><input id="mt-place" className="field" placeholder="Café, office or event venue" value={v.location} onChange={(e) => setV({ ...v, location: e.target.value })} /></Field>
          : <Field label="Call link"><input id="mt-url" className="field" type="url" required placeholder="https://meet.google.com/…" value={v.onlineUrl} onChange={(e) => setV({ ...v, onlineUrl: e.target.value })} /></Field>}
      </div>
      <Field label="Note (optional)"><input id="mt-note" className="field" maxLength={1000} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
      <ErrorBox error={err} />
      <span className="row"><button className="btn small" disabled={busy || !v.start}>Send proposal</button><button type="button" className="textbtn" onClick={() => setOpen(false)}>Cancel</button></span>
    </form>
  );
}
