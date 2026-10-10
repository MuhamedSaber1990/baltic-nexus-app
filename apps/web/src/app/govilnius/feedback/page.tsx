'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { ISSUE_STATUSES, issueStatusLabel, visitStatusLabel, type DataIssue, type FeedbackSummary, type Institution } from '@/lib/govdata';
import { useGovCan, useSession, useToast } from '@/components/providers';
import { Empty, ErrorBox, Field, Loading, PageHead } from '@/components/ui';
import { GovOnly, GovSample } from '@/components/gov-ui';

const npsTone = (n: number | null) => n == null ? '' : n >= 30 ? 'ok' : n >= 0 ? 'warn' : 'bad';
const scoreTone = (n: number) => n >= 9 ? 'ok' : n >= 7 ? 'warn' : 'bad';

function InstitutionForm({ visits, onDone }: { visits: FeedbackSummary['visits']; onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const { me } = useSession();
  const needsOrg = !me?.gov?.orgId;
  const { data: orgs } = useApi<Institution[]>(needsOrg ? '/govilnius/institutions' : null);
  const [f, setF] = useState({ note: '', visitId: '', orgId: '' });
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/govilnius/feedback/institution', { method: 'POST', json: { note: f.note, ...(f.visitId ? { visitId: f.visitId } : {}), ...(needsOrg && f.orgId ? { orgId: f.orgId } : {}) } });
      toast(t('Thank you, your feedback was saved.'));
      setF({ note: '', visitId: '', orgId: '' });
      onDone();
    } catch (x) { toast((x as Error).message, 'error'); }
  }
  return (
    <form onSubmit={submit} className="govsub">
      <div className="formgrid">
        <Field label={t('Visit (optional)')}>
          <select className="field" value={f.visitId} onChange={(e) => setF({ ...f, visitId: e.target.value })}>
            <option value="">{t('Not about one visit')}</option>{visits.map((v) => <option key={v.id} value={v.id}>{v.company}</option>)}</select>
        </Field>
        {needsOrg && <Field label={t('Institution')}>
          <select className="field" required value={f.orgId} onChange={(e) => setF({ ...f, orgId: e.target.value })}>
            <option value="">{t('Choose…')}</option>{orgs?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        </Field>}
      </div>
      <Field label={t('What worked, what should change?')}><textarea className="field" required minLength={3} maxLength={2000} rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      <div className="btnrow"><button className="btn small">{t('Send feedback')}</button></div>
    </form>
  );
}

function Issues() {
  const t = useT();
  const f = useFormat();
  const toast = useToast();
  const can = useGovCan();
  const manage = can('data.manage');
  const { data, error, reload } = useApi<DataIssue[]>('/govilnius/issues');
  const [form, setForm] = useState({ title: '', area: '' });
  const tone = { NEW: 'bad', IN_PROGRESS: 'warn', RESOLVED: 'ok' } as const;
  async function add(e: FormEvent) {
    e.preventDefault();
    try { await api('/govilnius/issues', { method: 'POST', json: form }); toast(t('Issue reported.')); setForm({ title: '', area: '' }); reload(); } catch (x) { toast((x as Error).message, 'error'); }
  }
  async function status(i: DataIssue, s: string) {
    try { await api(`/govilnius/issues/${i.id}`, { method: 'PATCH', json: { status: s } }); toast(t('Status changed.')); reload(); } catch (x) { toast((x as Error).message, 'error'); }
  }
  const open = data?.filter((i) => i.status !== 'RESOLVED').length ?? 0;
  return (
    <div className="panel">
      <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('Issues register')}</p><span className="small muted">{t('{n} open', { n: open })}</span></div>
      <ErrorBox error={error} />
      {!data ? <Loading /> : !data.length ? <Empty>{t('No issues reported.')}</Empty> : (
        <div className="tablewrap" style={{ marginTop: 12 }}><table className="table">
          <thead><tr><th>{t('Issue')}</th><th>{t('Area')}</th><th>{t('Reported by')}</th><th>{t('Status')}</th></tr></thead>
          <tbody>{data.map((i) => (
            <tr key={i.id}>
              <td>{i.title} <GovSample show={i.isSample} /><div className="small muted">{f.date(i.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}</div></td>
              <td><span className="tag">{i.area}</span></td>
              <td className="small">{i.reportedBy ?? '—'}</td>
              <td>{manage
                ? <select className="field" aria-label={t('Status')} value={i.status} onChange={(e) => status(i, e.target.value)}>{ISSUE_STATUSES.map((s) => <option key={s} value={s}>{issueStatusLabel(t, s)}</option>)}</select>
                : <span className={`badge ${tone[i.status]}`}>{issueStatusLabel(t, i.status)}</span>}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      <form className="govinline" onSubmit={add}>
        <input className="field" required minLength={3} maxLength={200} placeholder={t('What is wrong or out of date?')} aria-label={t('Issue')} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <input className="field" required maxLength={120} placeholder={t('Area, e.g. Talent & Workforce')} aria-label={t('Area')} value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} />
        <button className="btn small">{t('Report issue')}</button>
      </form>
    </div>
  );
}

function Feedback() {
  const t = useT();
  const f = useFormat();
  const { data, error, reload } = useApi<FeedbackSummary>('/govilnius/feedback');
  if (error && !data) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return (
    <div className="stack">
      <div className="metrics">
        <div className="metric"><span>{t('NPS')}</span><strong>{data.nps ?? '—'}</strong></div>
        <div className="metric"><span>{t('Response rate')}</span><strong>{data.responseRate == null ? '—' : `${data.responseRate}%`}</strong></div>
        <div className="metric"><span>{t('Answers')}</span><strong>{t('{a} of {s}', { a: data.answered, s: data.sent })}</strong></div>
        <div className="metric"><span>{t('Promoters / passives / detractors')}</span><strong>{data.promoters} / {data.passives} / {data.detractors}</strong></div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>{t('NPS = share of promoters (9–10) minus share of detractors (0–6) among visitors who answered the survey.')}</p>

      <div className="grid2 wide">
        <div className="panel">
          <p className="sectiontitle">{t('What visitors said')}</p>
          {data.comments.length ? <div className="list">{data.comments.map((c) => (
            <div key={c.id} className="listrow stackrow">
              <div className="between"><b>{c.company}</b><span className={`badge ${scoreTone(c.nps)}`}>{t('Score {n}', { n: c.nps })}</span></div>
              <p className="small muted" style={{ margin: '2px 0 6px' }}>{[c.author, f.date(c.respondedAt, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ')}</p>
              <p className="small" style={{ margin: 0, fontStyle: 'italic' }}>“{c.comment}”</p>
            </div>))}</div> : <Empty>{t('No survey comments yet.')}</Empty>}
        </div>
        <div className="panel">
          <p className="sectiontitle">{t('NPS by visit')}</p>
          {data.visits.length ? <div className="list">{data.visits.map((v) => (
            <div key={v.id} className="listrow">
              <span><Link href={`/govilnius/visits/${v.id}`}>{v.company}</Link><span className="small muted"> · {visitStatusLabel(t, v.status)}</span>
                <div className="small muted">{t('{a} of {s} answered', { a: v.answered, s: v.sent })}</div></span>
              <span className={`badge ${npsTone(v.nps)}`}>{v.nps == null ? '—' : v.nps}</span>
            </div>))}</div> : <Empty>{t('No surveys sent yet.')}</Empty>}
        </div>
      </div>

      <div className="panel">
        <p className="sectiontitle">{t('Feedback from institutions')}</p>
        {data.institutions.length ? <div className="list">{data.institutions.map((i) => (
          <div key={i.id} className="listrow stackrow">
            <div className="between"><b>{i.org.name ?? t('Institution')}</b><span className="small muted">{f.date(i.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
            <p className="small muted" style={{ margin: '2px 0 6px' }}>{[i.author, i.visit?.company].filter(Boolean).join(' · ')}</p>
            <p className="small" style={{ margin: 0 }}>{i.note}</p>
          </div>))}</div> : <Empty>{t('No feedback from institutions yet.')}</Empty>}
        <InstitutionForm visits={data.visits} onDone={reload} />
      </div>

      <Issues />
    </div>
  );
}

export default function Page() {
  const t = useT();
  return (
    <>
      <PageHead eyebrow={t('Go Vilnius')} title={t('Feedback')} sub={t('How visitors rated their visits, what partner institutions say, and data issues to fix.')} />
      <GovOnly need="feedback.view"><Feedback /></GovOnly>
    </>
  );
}
