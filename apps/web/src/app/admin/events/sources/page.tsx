'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { ErrorBox, Field, PageHead, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { fmtDateTime, label } from '@/lib/format';

interface Src { id: string; name: string; type: string; adapter: string; url: string | null; termsUrl: string | null; termsCheckedAt: string | null; termsNote: string | null; status: string; lastFetchedAt: string | null; lastFetchStatus: string | null; fetchIntervalMinutes: number }

function Sources() {
  const { data, reload } = useApi<Src[]>('/admin/events/sources');
  const toast = useToast();
  const [busy, setBusy] = useState<string>();
  const [f, setF] = useState({ name: '', type: 'ICAL', adapter: 'ical', url: '', termsUrl: '', termsNote: '' });
  const [err, setErr] = useState<Error>();
  async function status(s: Src, to: string) {
    try {
      let termsChecked = false;
      if (to === 'APPROVED' && !s.termsCheckedAt) { if (!confirm('Confirm you have checked this source\'s terms and recorded them.')) return; termsChecked = true; }
      await api(`/admin/events/sources/${s.id}/status`, { method: 'POST', json: { status: to, termsChecked } }); reload();
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  async function withdraw(s: Src) {
    if (!confirm(`Withdraw "${s.name}"? Fetching stops, events only this source listed are unpublished, and its links are removed from merged events.`)) return;
    try { const r = await api<{ unpublished: number; unlinked: number }>(`/admin/events/sources/${s.id}/withdraw`, { method: 'POST' }); toast(`Withdrawn: ${r.unpublished} events unpublished, ${r.unlinked} merged events unlinked.`); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  async function fetchNow(s: Src) {
    setBusy(s.id);
    try { const r = await api<{ counts: Record<string, number> }>(`/admin/events/sources/${s.id}/fetch`, { method: 'POST' }); toast(`Fetched: ${Object.entries(r.counts).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', ') || 'nothing new'}`); reload(); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(undefined); }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined);
    try { await api('/admin/events/sources', { method: 'POST', json: { name: f.name, type: f.type, adapter: f.adapter, url: f.url || undefined, termsUrl: f.termsUrl || undefined, termsNote: f.termsNote || undefined } }); setF({ ...f, name: '', url: '', termsUrl: '', termsNote: '' }); reload(); }
    catch (x) { setErr(x as Error); }
  }
  return (
    <div className="stack">
      <div className="tablewrap"><table className="table"><thead><tr><th>Source</th><th>Type</th><th>Status</th><th>Last fetch</th><th>Terms</th><th></th></tr></thead><tbody>
        {data?.map((s) => (
          <tr key={s.id}>
            <td><b>{s.name}</b>{s.url && <div className="small muted" style={{ wordBreak: 'break-all' }}>{s.url}</div>}</td>
            <td>{label(s.type)}</td>
            <td><Status value={s.status} /></td>
            <td className="small">{s.lastFetchedAt ? fmtDateTime(s.lastFetchedAt) : 'Never'}<div className="muted">{s.lastFetchStatus}</div></td>
            <td className="small">{s.termsCheckedAt ? `Checked ${fmtDateTime(s.termsCheckedAt)}` : 'Not checked'}{s.termsNote?.toLowerCase().includes('permission assumed') && <div><span className="badge warn">Permission assumed</span></div>}<div className="muted">{s.termsNote}</div></td>
            <td><div className="stack" style={{ gap: 6 }}>
              {s.status !== 'APPROVED' && s.status !== 'REJECTED' && <button className="textbtn" onClick={() => status(s, 'APPROVED')}>Approve</button>}
              {s.status === 'APPROVED' && <button className="textbtn" onClick={() => status(s, 'PAUSED')}>Pause</button>}
              {s.status === 'CANDIDATE' && <button className="textbtn danger" onClick={() => status(s, 'REJECTED')}>Reject</button>}
              {s.status === 'APPROVED' && s.url && <button className="textbtn" disabled={busy === s.id} onClick={() => fetchNow(s)}>{busy === s.id ? 'Fetching…' : 'Fetch now'}</button>}
              {s.status !== 'REJECTED' && s.type !== 'ORGANIZER_SUBMISSION' && <button className="textbtn danger" onClick={() => withdraw(s)}>Withdraw</button>}
            </div></td>
          </tr>))}
      </tbody></table></div>
      <form className="panel" onSubmit={add}>
        <p className="sectiontitle">Add a candidate source</p>
        <p className="small muted">New sources start as Candidate. Nothing is fetched until you record a terms check and approve it.</p>
        <div className="formgrid">
          <Field label="Name"><input className="field" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Type and reader"><select className="field" value={`${f.type}|${f.adapter}`} onChange={(e) => { const [type, adapter] = e.target.value.split('|'); setF({ ...f, type: type!, adapter: adapter! }); }}>
            <option value="ICAL|ical">iCal feed</option><option value="RSS|generic-rss">RSS feed</option><option value="RSS|startup-lithuania">Startup Lithuania style RSS</option><option value="MANUAL|generic">Manual entry only</option></select></Field>
          <Field label="Feed URL"><input className="field" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
          <Field label="Terms URL"><input className="field" type="url" value={f.termsUrl} onChange={(e) => setF({ ...f, termsUrl: e.target.value })} /></Field>
        </div>
        <Field label="Terms note"><input className="field" value={f.termsNote} onChange={(e) => setF({ ...f, termsNote: e.target.value })} /></Field>
        <ErrorBox error={err} />
        <div className="btnrow"><button className="btn" type="submit">Add source</button></div>
      </form>
    </div>
  );
}
export default function Page() { return <><PageHead eyebrow="Admin" title="Source register" sub="Only Approved sources are fetched. The check happens when each fetch runs." /><AdminOnly><Sources /></AdminOnly></>; }
