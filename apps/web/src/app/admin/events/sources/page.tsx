'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { ErrorBox, Field, PageHead, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { label } from '@/lib/format';
import { useFormat, useT } from '@/lib/i18n';

interface Src { id: string; name: string; type: string; adapter: string; url: string | null; termsUrl: string | null; termsCheckedAt: string | null; termsNote: string | null; status: string; lastFetchedAt: string | null; lastFetchStatus: string | null; fetchIntervalMinutes: number }

function Sources() {
  const { data, reload } = useApi<Src[]>('/admin/events/sources');
  const toast = useToast();
  const t = useT();
  const fm = useFormat();
  const dt = (d: string) => `${fm.date(d)} · ${fm.time(d)}`;
  const [busy, setBusy] = useState<string>();
  const [f, setF] = useState({ name: '', type: 'ICAL', adapter: 'ical', url: '', termsUrl: '', termsNote: '' });
  const [err, setErr] = useState<Error>();
  async function status(s: Src, to: string) {
    try {
      let termsChecked = false;
      if (to === 'APPROVED' && !s.termsCheckedAt) { if (!confirm(t('Confirm you have checked this source’s terms and recorded them.'))) return; termsChecked = true; }
      await api(`/admin/events/sources/${s.id}/status`, { method: 'POST', json: { status: to, termsChecked } }); reload();
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  async function withdraw(s: Src) {
    if (!confirm(t('Withdraw “{name}”? Fetching stops, events only this source listed are unpublished, and its links are removed from merged events.', { name: s.name }))) return;
    try { const r = await api<{ unpublished: number; unlinked: number }>(`/admin/events/sources/${s.id}/withdraw`, { method: 'POST' }); toast(t('Withdrawn: {unpublished} events unpublished, {unlinked} merged events unlinked.', { unpublished: r.unpublished, unlinked: r.unlinked })); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  async function fetchNow(s: Src) {
    setBusy(s.id);
    try { const r = await api<{ counts: Record<string, number> }>(`/admin/events/sources/${s.id}/fetch`, { method: 'POST' }); toast(t('Fetched: {what}', { what: Object.entries(r.counts).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', ') || t('nothing new') })); reload(); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(undefined); }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined);
    try { await api('/admin/events/sources', { method: 'POST', json: { name: f.name, type: f.type, adapter: f.adapter, url: f.url || undefined, termsUrl: f.termsUrl || undefined, termsNote: f.termsNote || undefined } }); setF({ ...f, name: '', url: '', termsUrl: '', termsNote: '' }); reload(); }
    catch (x) { setErr(x as Error); }
  }
  return (
    <div className="stack">
      <div className="tablewrap"><table className="table"><thead><tr><th>{t('Source')}</th><th>{t('Type')}</th><th>{t('Status')}</th><th>{t('Last fetch')}</th><th>{t('Terms')}</th><th></th></tr></thead><tbody>
        {data?.map((s) => (
          <tr key={s.id}>
            <td><b>{s.name}</b>{s.url && <div className="small muted" style={{ wordBreak: 'break-all' }}>{s.url}</div>}</td>
            <td>{t(label(s.type))}</td>
            <td><Status value={s.status} /></td>
            <td className="small">{s.lastFetchedAt ? dt(s.lastFetchedAt) : t('Never')}<div className="muted">{s.lastFetchStatus}</div></td>
            <td className="small">{s.termsCheckedAt ? t('Checked {date}', { date: dt(s.termsCheckedAt) }) : t('Not checked')}{s.termsNote?.toLowerCase().includes('permission assumed') && <div><span className="badge warn">{t('Permission assumed')}</span></div>}<div className="muted">{s.termsNote}</div></td>
            <td><div className="stack" style={{ gap: 6 }}>
              {s.status !== 'APPROVED' && s.status !== 'REJECTED' && <button className="textbtn" onClick={() => status(s, 'APPROVED')}>{t('Approve')}</button>}
              {s.status === 'APPROVED' && <button className="textbtn" onClick={() => status(s, 'PAUSED')}>{t('Pause')}</button>}
              {s.status === 'CANDIDATE' && <button className="textbtn danger" onClick={() => status(s, 'REJECTED')}>{t('Reject')}</button>}
              {s.status === 'APPROVED' && s.url && <button className="textbtn" disabled={busy === s.id} onClick={() => fetchNow(s)}>{busy === s.id ? t('Fetching…') : t('Fetch now')}</button>}
              {s.status !== 'REJECTED' && s.type !== 'ORGANIZER_SUBMISSION' && <button className="textbtn danger" onClick={() => withdraw(s)}>{t('Withdraw')}</button>}
            </div></td>
          </tr>))}
      </tbody></table></div>
      <form className="panel" onSubmit={add}>
        <p className="sectiontitle">{t('Add a candidate source')}</p>
        <p className="small muted">{t('New sources start as Candidate. Nothing is fetched until you record a terms check and approve it.')}</p>
        <div className="formgrid">
          <Field label={t('Source name')}><input className="field" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label={t('Type and reader')}><select className="field" value={`${f.type}|${f.adapter}`} onChange={(e) => { const [type, adapter] = e.target.value.split('|'); setF({ ...f, type: type!, adapter: adapter! }); }}>
            <option value="ICAL|ical">{t('iCal feed')}</option><option value="RSS|generic-rss">{t('RSS feed')}</option><option value="RSS|startup-lithuania">{t('Startup Lithuania style RSS')}</option><option value="MANUAL|generic">{t('Manual entry only')}</option></select></Field>
          <Field label={t('Feed URL')}><input className="field" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
          <Field label={t('Terms URL')}><input className="field" type="url" value={f.termsUrl} onChange={(e) => setF({ ...f, termsUrl: e.target.value })} /></Field>
        </div>
        <Field label={t('Terms note')}><input className="field" value={f.termsNote} onChange={(e) => setF({ ...f, termsNote: e.target.value })} /></Field>
        <ErrorBox error={err} />
        <div className="btnrow"><button className="btn" type="submit">{t('Add source')}</button></div>
      </form>
    </div>
  );
}
export default function Page() { const t = useT(); return <><PageHead eyebrow={t('Admin')} title={t('Source register')} sub={t('Only Approved sources are fetched. The check happens when each fetch runs.')} /><AdminOnly><Sources /></AdminOnly></>; }
