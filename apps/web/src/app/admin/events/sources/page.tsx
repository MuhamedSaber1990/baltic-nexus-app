'use client';
import React, { useState } from 'react';
import { api, apiUrl, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { Empty, ErrorBox, Field, Loading, PageHead, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { label } from '@/lib/format';
import { useFormat, useT } from '@/lib/i18n';

interface CrawlConfig { linkPattern?: string; excludePattern?: string; nextPattern?: string; maxPages?: number; delayMs?: number; respectRobots?: boolean }
interface Src { id: string; name: string; type: string; adapter: string; url: string | null; termsUrl: string | null; termsCheckedAt: string | null; termsNote: string | null; status: string; lastFetchedAt: string | null; lastFetchStatus: string | null; fetchIntervalMinutes: number; crawlConfig: CrawlConfig | null }

const CRAWL_DEFAULTS: Required<CrawlConfig> = { linkPattern: '', excludePattern: '', nextPattern: '', maxPages: 30, delayMs: 1500, respectRobots: true };
/** What the crawler reads and how politely: a crawl source's settings, in the add form and when editing a source. */
function CrawlFields({ value, onChange }: { value: Required<CrawlConfig>; onChange: (v: Required<CrawlConfig>) => void }) {
  const t = useT();
  const set = <K extends keyof CrawlConfig>(k: K, v: Required<CrawlConfig>[K]) => onChange({ ...value, [k]: v });
  return (
    <>
      <div className="formgrid">
        <Field label={t('Link pattern (regular expression)')} hint={t('Default: same site, address contains "event" or "rengin"')}><input className="field" placeholder="event|rengin" value={value.linkPattern} onChange={(e) => set('linkPattern', e.target.value)} /></Field>
        <Field label={t('Leave out links or titles matching (optional)')}><input className="field" placeholder="disertacij|koncert" value={value.excludePattern} onChange={(e) => set('excludePattern', e.target.value)} /></Field>
        <Field label={t('Next page link pattern (optional)')}><input className="field" placeholder="page=\d+" value={value.nextPattern} onChange={(e) => set('nextPattern', e.target.value)} /></Field>
        <Field label={t('Max pages per run')}><input className="field" type="number" min={1} max={100} value={value.maxPages} onChange={(e) => set('maxPages', Number(e.target.value) || 1)} /></Field>
        <Field label={t('Delay between pages (ms)')}><input className="field" type="number" min={250} max={30000} step={250} value={value.delayMs} onChange={(e) => set('delayMs', Number(e.target.value) || 250)} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={value.respectRobots} onChange={(e) => set('respectRobots', e.target.checked)} /><span>{t('Respect robots.txt (rules and crawl delay)')}</span></label>
    </>
  );
}
/** The settings to send: only a pattern that was typed, so the server keeps its defaults otherwise. */
const crawlBody = (c: Required<CrawlConfig>) => ({ ...(c.linkPattern.trim() ? { linkPattern: c.linkPattern.trim() } : {}), ...(c.excludePattern.trim() ? { excludePattern: c.excludePattern.trim() } : {}), ...(c.nextPattern.trim() ? { nextPattern: c.nextPattern.trim() } : {}), maxPages: c.maxPages, delayMs: c.delayMs, respectRobots: c.respectRobots });
const crawlForm = (c: CrawlConfig | null): Required<CrawlConfig> => ({ ...CRAWL_DEFAULTS, ...Object.fromEntries(Object.entries(c ?? {}).filter(([, v]) => v != null)) });

interface Run { at: string; items?: number; counts?: Record<string, number>; crawl?: { listings: number; pagesFetched: number; skippedRobots: number; parseFailures: number; fetchErrors: number; past: number; noDate: number; budgetHit: boolean } | null }
/** What each fetch of one source did, newest first. */
function Runs({ s }: { s: Src }) {
  const t = useT();
  const fm = useFormat();
  const { data } = useApi<Run[]>(`/admin/events/sources/${s.id}/runs`);
  if (!data) return null;
  if (!data.length) return <p className="small muted" style={{ margin: '8px 0 0' }}>{t('No runs yet.')}</p>;
  const crawl = data.some((r) => r.crawl);
  return (
    <div className="tablewrap" style={{ marginTop: 8 }}><table className="table small"><thead><tr>
      <th>{t('Run')}</th><th>{t('Items')}</th><th>{t('Published')}</th><th>{t('To review')}</th><th>{t('Merged')}</th><th>{t('Held')}</th><th>{t('Updated')}</th><th>{t('Unchanged')}</th>
      {crawl && <><th>{t('Pages')}</th><th>{t('Skipped by robots')}</th><th>{t('Parse failures')}</th><th>{t('Fetch errors')}</th><th>{t('Past')}</th><th>{t('Without date')}</th></>}
    </tr></thead><tbody>
      {data.map((r) => <tr key={r.at}><td>{fm.date(r.at)} · {fm.time(r.at)}</td><td>{r.items ?? ''}</td>
        {['published', 'review', 'merged', 'held', 'updated', 'unchanged'].map((k) => <td key={k}>{r.counts?.[k] ?? ''}</td>)}
        {crawl && <><td>{r.crawl?.pagesFetched ?? ''}</td><td>{r.crawl?.skippedRobots ?? ''}</td><td>{r.crawl?.parseFailures ?? ''}</td><td>{r.crawl?.fetchErrors ?? ''}</td><td>{r.crawl?.past ?? ''}</td><td>{r.crawl ? `${r.crawl.noDate}${r.crawl.budgetHit ? ` · ${t('stopped at time budget')}` : ''}` : ''}</td></>}
      </tr>)}
    </tbody></table></div>
  );
}

function CrawlEditor({ s, onDone }: { s: Src; onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const [c, setC] = useState(() => crawlForm(s.crawlConfig));
  async function save() {
    try {
      const body: Record<string, unknown> = crawlBody(c);
      // Clearing a pattern cannot be sent as "nothing"; an empty pattern is refused, so a cleared field keeps the old one.
      await api(`/admin/events/sources/${s.id}/crawl`, { method: 'PATCH', json: body }); toast(t('Crawl settings saved.')); onDone();
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  return <div className="panel stack" style={{ marginTop: 8 }}><CrawlFields value={c} onChange={setC} /><div className="btnrow"><button type="button" className="btn small" onClick={save}>{t('Save crawl settings')}</button></div></div>;
}

function Sources() {
  const { data, error, loading, reload } = useApi<Src[]>('/admin/events/sources');
  const toast = useToast();
  const t = useT();
  const fm = useFormat();
  const dt = (d: string) => `${fm.date(d)} · ${fm.time(d)}`;
  const [busy, setBusy] = useState<string>();
  const [f, setF] = useState({ name: '', type: 'ICAL', adapter: 'ical', url: '', termsUrl: '', termsNote: '' });
  const [crawl, setCrawl] = useState<Required<CrawlConfig>>(CRAWL_DEFAULTS);
  const [editing, setEditing] = useState<string>();
  const [runsOf, setRunsOf] = useState<string>();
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
    try {
      const r = await api<{ counts?: Record<string, number>; queued?: boolean }>(`/admin/events/sources/${s.id}/fetch`, { method: 'POST' });
      if (r.queued) toast(t('Crawl started. The result appears under Last fetch in a minute or two.'));
      else toast(t('Fetched: {what}', { what: Object.entries(r.counts ?? {}).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', ') || t('nothing new') }));
      reload();
    }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(undefined); }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined);
    try {
      await api('/admin/events/sources', { method: 'POST', json: { name: f.name, type: f.type, adapter: f.adapter, url: f.url || undefined, termsUrl: f.termsUrl || undefined, termsNote: f.termsNote || undefined,
        ...(f.type === 'CRAWL' ? { crawlConfig: crawlBody(crawl) } : {}) } });
      setF({ ...f, name: '', url: '', termsUrl: '', termsNote: '' }); setCrawl(CRAWL_DEFAULTS); reload();
    }
    catch (x) { setErr(x as Error); }
  }
  return (
    <div className="stack">
      <div className="between"><span className="small muted">{t('Every run of every source is recorded; download them all for the evaluation.')}</span>
        <a className="btn secondary small" href={apiUrl('/admin/events/sources/runs.csv')}>{t('Download runs CSV')}</a></div>
      {/* A failed load used to look like an empty register. */}
      <ErrorBox error={error} />
      {!data && loading && <Loading />}
      {data && !data.length && <Empty>{t('No sources yet. Add the first candidate source below.')}</Empty>}
      {!!data?.length && <div className="tablewrap"><table className="table"><thead><tr><th>{t('Source')}</th><th>{t('Type')}</th><th>{t('Status')}</th><th>{t('Last fetch')}</th><th>{t('Terms')}</th><th></th></tr></thead><tbody>
        {data?.map((s) => (
          <React.Fragment key={s.id}>
          <tr>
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
              {s.lastFetchedAt && <button className="textbtn" onClick={() => setRunsOf(runsOf === s.id ? undefined : s.id)}>{runsOf === s.id ? t('Hide runs') : t('Runs')}</button>}
              {s.type === 'CRAWL' && <button className="textbtn" onClick={() => setEditing(editing === s.id ? undefined : s.id)}>{editing === s.id ? t('Close') : t('Edit crawl settings')}</button>}
              {s.status !== 'REJECTED' && s.type !== 'ORGANIZER_SUBMISSION' && <button className="textbtn danger" onClick={() => withdraw(s)}>{t('Withdraw')}</button>}
            </div></td>
          </tr>
          {editing === s.id && <tr key={`${s.id}-crawl`}><td colSpan={6}><CrawlEditor s={s} onDone={() => { setEditing(undefined); reload(); }} /></td></tr>}
          {runsOf === s.id && <tr key={`${s.id}-runs`}><td colSpan={6}><Runs s={s} /></td></tr>}
        </React.Fragment>))}
      </tbody></table></div>}
      <form className="panel" onSubmit={add}>
        <p className="sectiontitle">{t('Add a candidate source')}</p>
        <p className="small muted">{t('New sources start as Candidate. Nothing is fetched until you record a terms check and approve it.')}</p>
        <div className="formgrid">
          <Field label={t('Source name')}><input className="field" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label={t('Type and reader')}><select className="field" value={`${f.type}|${f.adapter}`} onChange={(e) => { const [type, adapter] = e.target.value.split('|'); setF({ ...f, type: type!, adapter: adapter! }); }}>
            <option value="ICAL|ical">{t('iCal feed')}</option><option value="RSS|generic-rss">{t('RSS feed')}</option><option value="RSS|startup-lithuania">{t('Startup Lithuania style RSS')}</option><option value="CRAWL|crawl">{t('Website listing (crawl)')}</option><option value="MANUAL|generic">{t('Manual entry only')}</option></select></Field>
          <Field label={f.type === 'CRAWL' ? t('Listing page URL') : t('Feed URL')}><input className="field" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
          <Field label={t('Terms URL')}><input className="field" type="url" value={f.termsUrl} onChange={(e) => setF({ ...f, termsUrl: e.target.value })} /></Field>
        </div>
        <Field label={t('Terms note')}><input className="field" value={f.termsNote} onChange={(e) => setF({ ...f, termsNote: e.target.value })} /></Field>
        {f.type === 'CRAWL' && <>
          <p className="small muted">{t('The crawler reads the listing page and the event pages it links to, within the site, with pauses between pages. It keeps only event facts: title, date, place, organizer and link.')}</p>
          <CrawlFields value={crawl} onChange={setCrawl} />
        </>}
        <ErrorBox error={err} />
        <div className="btnrow"><button className="btn" type="submit">{t('Add source')}</button></div>
      </form>
    </div>
  );
}
export default function Page() { const t = useT(); return <><PageHead eyebrow={t('Admin')} title={t('Source register')} sub={t('Only Approved sources are fetched. The check happens when each fetch runs.')} /><AdminOnly><Sources /></AdminOnly></>; }
