'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { GAP_COVERAGE, RFI_STATUSES, VISIT_SECTORS, coverageLabel, rfiStatusLabel, sectorLabel, visitStatusLabel, type DataGap, type DataHubSection, type Rfi } from '@/lib/govdata';
import { useGovCan, useToast } from '@/components/providers';
import { Empty, ErrorBox, Field, Loading, PageHead } from '@/components/ui';
import { GovBar, GovOnly, GovSample } from '@/components/gov-ui';

type Run = (fn: () => Promise<unknown>, done: string) => Promise<boolean>;
function useRun(): Run {
  const toast = useToast();
  return async (fn, done) => {
    try { await fn(); toast(done); return true; } catch (e) { toast((e as Error).message, 'error'); return false; }
  };
}

// ------------------------------------------------------------ Sections

function SectionForm({ initial, onDone }: { initial?: DataHubSection; onDone: (saved: boolean) => void }) {
  const t = useT();
  const run = useRun();
  const [f, setF] = useState({ title: initial?.title ?? '', description: initial?.description ?? '', scope: initial?.scope ?? '', completeness: initial?.completeness ?? 0 });
  async function submit(e: FormEvent) {
    e.preventDefault();
    const json = { title: f.title, description: f.description || null, scope: f.scope || null, completeness: Number(f.completeness) };
    const ok = await run(() => initial ? api(`/govilnius/datahub/sections/${initial.id}`, { method: 'PATCH', json }) : api('/govilnius/datahub/sections', { method: 'POST', json }), t('Section saved.'));
    if (ok) onDone(true);
  }
  return (
    <form className="govsub" onSubmit={submit}>
      <div className="formgrid">
        <Field label={t('Title')}><input className="field" required maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label={t('Where it is published')}><input className="field" maxLength={160} value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })} /></Field>
      </div>
      <Field label={t('Description')}><input className="field" maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <Field label={t('Completeness: {n}%', { n: f.completeness })}>
        <input type="range" min={0} max={100} step={5} value={f.completeness} onChange={(e) => setF({ ...f, completeness: Number(e.target.value) })} style={{ width: '100%' }} />
      </Field>
      <div className="btnrow"><button className="btn small">{t('Save')}</button><button type="button" className="btn small secondary" onClick={() => onDone(false)}>{t('Cancel')}</button></div>
    </form>
  );
}

function Sections({ sections, manage, reload }: { sections: DataHubSection[]; manage: boolean; reload: () => void }) {
  const t = useT();
  const f = useFormat();
  const run = useRun();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="panel">
      <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('Data Hub sections')}</p>
        {manage && editing !== 'new' && <button type="button" className="btn small secondary" onClick={() => setEditing('new')}>{t('Add section')}</button>}</div>
      {editing === 'new' && <SectionForm onDone={(s) => { setEditing(null); if (s) reload(); }} />}
      {!sections.length && <Empty>{t('No sections yet.')}</Empty>}
      <div className="govcards" style={{ marginTop: 12 }}>
        {sections.map((s) => editing === s.id ? <SectionForm key={s.id} initial={s} onDone={(saved) => { setEditing(null); if (saved) reload(); }} /> : (
          <div key={s.id} className="govtile">
            <div className="between"><b>{s.title}</b>{s.scope && <span className="tag">{s.scope}</span>}</div>
            {s.description && <p className="small muted" style={{ margin: '4px 0 10px' }}>{s.description}</p>}
            <GovBar value={s.completeness} label={t('Completeness')} />
            <div className="between" style={{ marginTop: 8 }}>
              <span className="small muted">{t('Updated {date}', { date: f.date(s.updatedAt, { day: 'numeric', month: 'short', year: 'numeric' }) })} <GovSample show={s.isSample} /></span>
              {manage && <span className="row">
                <button type="button" className="textbtn" onClick={() => setEditing(s.id)}>{t('Edit')}</button>
                <button type="button" className="textbtn danger" onClick={async () => { if (confirm(t('Remove this section?')) && await run(() => api(`/govilnius/datahub/sections/${s.id}`, { method: 'DELETE' }), t('Section removed.'))) reload(); }}>{t('Remove')}</button>
              </span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ Gaps

function Gaps({ gaps, manage, reload }: { gaps: DataGap[]; manage: boolean; reload: () => void }) {
  const t = useT();
  const run = useRun();
  const [f, setF] = useState({ need: '', coverage: 'NO', priority: '' });
  const tone = { YES: 'ok', PARTIAL: 'warn', NO: 'bad' } as const;
  async function add(e: FormEvent) {
    e.preventDefault();
    if (await run(() => api('/govilnius/datahub/gaps', { method: 'POST', json: f }), t('Gap added.'))) { setF({ need: '', coverage: 'NO', priority: '' }); reload(); }
  }
  const patch = async (g: DataGap, json: Partial<DataGap>) => { if (await run(() => api(`/govilnius/datahub/gaps/${g.id}`, { method: 'PATCH', json }), t('Gap updated.'))) reload(); };
  return (
    <div className="panel">
      <p className="sectiontitle">{t('What investors ask for and what we have')}</p>
      {gaps.length ? (
        <div className="tablewrap"><table className="table">
          <thead><tr><th>{t('Need')}</th><th>{t('Covered')}</th><th>{t('Priority')}</th>{manage && <th />}</tr></thead>
          <tbody>{gaps.map((g) => (
            <tr key={g.id}>
              <td>{g.need} <GovSample show={g.isSample} /></td>
              <td>{manage
                ? <select className="field" aria-label={t('Covered')} value={g.coverage} onChange={(e) => patch(g, { coverage: e.target.value as DataGap['coverage'] })}>
                  {GAP_COVERAGE.map((c) => <option key={c} value={c}>{coverageLabel(t, c)}</option>)}</select>
                : <span className={`badge ${tone[g.coverage]}`}>{coverageLabel(t, g.coverage)}</span>}</td>
              <td><span className="tag">{g.priority}</span></td>
              {manage && <td><button type="button" className="textbtn danger" onClick={async () => { if (confirm(t('Remove this gap?')) && await run(() => api(`/govilnius/datahub/gaps/${g.id}`, { method: 'DELETE' }), t('Gap removed.'))) reload(); }}>{t('Remove')}</button></td>}
            </tr>))}</tbody>
        </table></div>
      ) : <Empty>{t('No gaps recorded.')}</Empty>}
      {manage && (
        <form className="govinline" onSubmit={add}>
          <input className="field" required maxLength={300} placeholder={t('Need')} aria-label={t('Need')} value={f.need} onChange={(e) => setF({ ...f, need: e.target.value })} />
          <select className="field" aria-label={t('Covered')} value={f.coverage} onChange={(e) => setF({ ...f, coverage: e.target.value })}>
            {GAP_COVERAGE.map((c) => <option key={c} value={c}>{coverageLabel(t, c)}</option>)}</select>
          <input className="field" required maxLength={80} placeholder={t('Priority')} aria-label={t('Priority')} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} />
          <button className="btn small">{t('Add gap')}</button>
        </form>
      )}
    </div>
  );
}

// ------------------------------------------------------------ RFI archive

function RfiDetail({ id, manage, onChange }: { id: string; manage: boolean; onChange: () => void }) {
  const t = useT();
  const f = useFormat();
  const run = useRun();
  const { data, reload } = useApi<Rfi>(`/govilnius/rfis/${id}`);
  const [answer, setAnswer] = useState<string | null>(null);
  if (!data) return <Loading />;
  const refresh = () => { reload(); onChange(); };
  return (
    <div className="govsub stack" style={{ gap: 10 }}>
      {data.questions && <div><span className="formlabel">{t('Questions')}</span><p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{data.questions}</p></div>}
      {data.answer && answer === null && <div><span className="formlabel">{t('Answer')}</span><p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{data.answer}</p></div>}
      <div>
        <span className="formlabel">{t('Linked visits')}</span>
        {data.visits?.length ? <div className="list">{data.visits.map((v) => (
          <div key={v.id} className="listrow"><Link href={`/govilnius/visits/${v.id}`}>{v.company}</Link>
            <span className="small muted">{v.refNo} · {f.date(v.startDate, { day: 'numeric', month: 'short', year: 'numeric' })} · {visitStatusLabel(t, v.status)}</span></div>))}</div>
          : <p className="small muted" style={{ margin: 0 }}>{t('No visits linked to this RFI yet.')}</p>}
      </div>
      {manage && data.status !== 'CLOSED' && (answer === null
        ? <div className="row">
          <button type="button" className="btn small" onClick={() => setAnswer(data.answer ?? '')}>{data.answer ? t('Edit answer') : t('Answer')}</button>
          <button type="button" className="btn small secondary" onClick={async () => { if (await run(() => api(`/govilnius/rfis/${id}/close`, { method: 'POST' }), t('RFI closed.'))) refresh(); }}>{t('Close')}</button>
        </div>
        : <form onSubmit={async (e) => { e.preventDefault(); if (await run(() => api(`/govilnius/rfis/${id}/answer`, { method: 'POST', json: { answer } }), t('Answer saved.'))) { setAnswer(null); refresh(); } }}>
          <textarea className="field" required rows={5} maxLength={10000} aria-label={t('Answer')} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <div className="btnrow"><button className="btn small">{t('Save answer')}</button><button type="button" className="btn small secondary" onClick={() => setAnswer(null)}>{t('Cancel')}</button></div>
        </form>)}
    </div>
  );
}

function NewRfi({ onDone }: { onDone: (saved: boolean) => void }) {
  const t = useT();
  const run = useRun();
  const [f, setF] = useState({ refNo: '', company: '', contact: '', sector: 'FINTECH', receivedAt: '', questions: '' });
  async function submit(e: FormEvent) {
    e.preventDefault();
    const json = { company: f.company, sector: f.sector, ...(f.refNo ? { refNo: f.refNo.toUpperCase() } : {}), ...(f.contact ? { contact: f.contact } : {}),
      ...(f.receivedAt ? { receivedAt: f.receivedAt } : {}), ...(f.questions ? { questions: f.questions } : {}) };
    if (await run(() => api('/govilnius/rfis', { method: 'POST', json }), t('RFI registered.'))) onDone(true);
  }
  return (
    <form className="govsub" onSubmit={submit}>
      <div className="formgrid">
        <Field label={t('Company')}><input className="field" required maxLength={160} value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></Field>
        <Field label={t('Contact person')}><input className="field" maxLength={160} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field>
        <Field label={t('Sector')}><select className="field" value={f.sector} onChange={(e) => setF({ ...f, sector: e.target.value })}>{VISIT_SECTORS.map((s) => <option key={s} value={s}>{sectorLabel(t, s)}</option>)}</select></Field>
        <Field label={t('Received')}><input className="field" type="date" value={f.receivedAt} onChange={(e) => setF({ ...f, receivedAt: e.target.value })} /></Field>
      </div>
      <Field label={t('Reference number')} hint={t('Leave empty to number it automatically (RFI-year-001).')}><input className="field" maxLength={40} value={f.refNo} onChange={(e) => setF({ ...f, refNo: e.target.value })} /></Field>
      <Field label={t('Questions')}><textarea className="field" rows={4} maxLength={5000} value={f.questions} onChange={(e) => setF({ ...f, questions: e.target.value })} /></Field>
      <div className="btnrow"><button className="btn small">{t('Register RFI')}</button><button type="button" className="btn small secondary" onClick={() => onDone(false)}>{t('Cancel')}</button></div>
    </form>
  );
}

function Rfis({ manage }: { manage: boolean }) {
  const t = useT();
  const f = useFormat();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState({ q: '', status: '', sector: '' });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const params = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
  const { data, error, reload } = useApi<Rfi[]>(`/govilnius/rfis${params ? `?${params}` : ''}`);
  const tone = { NEW: 'warn', ANSWERED: 'ok', CLOSED: '' } as const;
  return (
    <div className="panel">
      <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('RFI archive')}</p>
        {manage && !adding && <button type="button" className="btn small secondary" onClick={() => setAdding(true)}>{t('Register RFI')}</button>}</div>
      {adding && <NewRfi onDone={(s) => { setAdding(false); if (s) reload(); }} />}
      <form className="toolbar" style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); setFilter({ ...filter, q: q.trim() }); }}>
        <input className="field" type="search" placeholder={t('Search by number, company or contact')} aria-label={t('Search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="field" aria-label={t('Status')} value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
          <option value="">{t('All statuses')}</option>{RFI_STATUSES.map((s) => <option key={s} value={s}>{rfiStatusLabel(t, s)}</option>)}</select>
        <select className="field" aria-label={t('Sector')} value={filter.sector} onChange={(e) => setFilter({ ...filter, sector: e.target.value })}>
          <option value="">{t('All sectors')}</option>{VISIT_SECTORS.map((s) => <option key={s} value={s}>{sectorLabel(t, s)}</option>)}</select>
        <button className="btn small secondary">{t('Search')}</button>
      </form>
      <ErrorBox error={error} />
      {!data ? <Loading /> : !data.length ? <Empty>{t('No RFIs match.')}</Empty> : (
        <div className="list">{data.map((r) => (
          <div key={r.id} className="listrow stackrow">
            <div className="between">
              <span><button type="button" className="textbtn" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>{r.refNo}</button>{' '}
                <b>{r.company}</b>{r.contact && <span className="small muted"> / {r.contact}</span>} <GovSample show={r.isSample} /></span>
              <span className="row">
                <span className="tag">{sectorLabel(t, r.sector)}</span>
                <span className="small muted">{f.date(r.receivedAt, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                {!!r._count?.visits && <span className="small muted">{t('{n} visits', { n: r._count.visits })}</span>}
                <span className={`badge ${tone[r.status]}`}>{rfiStatusLabel(t, r.status)}</span>
              </span>
            </div>
            {open === r.id && <RfiDetail id={r.id} manage={manage} onChange={reload} />}
          </div>))}</div>
      )}
    </div>
  );
}

function DataHub() {
  const t = useT();
  const can = useGovCan();
  const manage = can('data.manage');
  const { data, error, reload } = useApi<{ sections: DataHubSection[]; gaps: DataGap[] }>('/govilnius/datahub');
  if (error && !data) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const avg = data.sections.length ? Math.round(data.sections.reduce((s, x) => s + x.completeness, 0) / data.sections.length) : 0;
  return (
    <div className="stack">
      <div className="metrics">
        <div className="metric"><span>{t('Sections')}</span><strong>{data.sections.length}</strong></div>
        <div className="metric"><span>{t('Average completeness')}</span><strong>{avg}%</strong></div>
        <div className="metric"><span>{t('Open gaps')}</span><strong>{data.gaps.filter((g) => g.coverage !== 'YES').length}</strong></div>
      </div>
      <Sections sections={data.sections} manage={manage} reload={reload} />
      <Gaps gaps={data.gaps} manage={manage} reload={reload} />
      <Rfis manage={manage} />
    </div>
  );
}

export default function Page() {
  const t = useT();
  return (
    <>
      <PageHead eyebrow={t('Go Vilnius')} title={t('Investor Data Hub')} sub={t('What we publish for investors, where data is missing, and every request for information.')} />
      <GovOnly need="visits.view"><DataHub /></GovOnly>
    </>
  );
}
