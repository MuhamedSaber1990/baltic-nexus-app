'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useLocale, useT } from '@/lib/i18n';
import { emailTypo,
  asDate, BOOKABLE, canMove, BOOKING_LABEL, COST_CATEGORIES, COST_LABEL, EMAIL_LABEL, eurAmount, KIND_LABEL, SECTOR_LABEL, SECTORS, STATUS_LABEL, STATUSES, VISITOR_LABEL, VISITOR_TYPES,
  type VisitDetail, type VisitMeta,
} from '@/lib/visits';
import { useGovCan, useToast } from './providers';
import { useRun, VisitStatus } from './visit-ui';
import { Empty, Field } from './ui';

type TabProps = { v: VisitDetail; meta?: VisitMeta; reload: () => void };

// ------------------------------------------------------------------ People

function DelegateForm({ v, d, onDone }: { v: VisitDetail; d?: VisitDetail['delegates'][number]; onDone: (changed: boolean) => void }) {
  const t = useT();
  const [form, setForm] = useState({ name: d?.name ?? '', email: d?.email ?? '', title: d?.title ?? '', organization: d?.organization ?? '', isPrimary: d?.isPrimary ?? false });
  const { run, busy } = useRun(() => onDone(true));
  return (
    <form className="visit-form" onSubmit={(e) => { e.preventDefault(); void run(() => d ? api(`/govilnius/visits/${v.id}/delegates/${d.id}`, { method: 'PATCH', json: form })
      : api(`/govilnius/visits/${v.id}/delegates`, { method: 'POST', json: form }), d ? t('Saved') : t('Delegate added')); }}>
      <div className="formgrid">
        <Field label={t('Name')}><input className="field" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label={t('Email')} hint={emailTypo(form.email) ? t('Did you mean {email}?', { email: emailTypo(form.email)! }) : t('Linked to their Baltic Nexus account when the address matches.')}><input className="field" type="email" maxLength={200} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label={t('Title')}><input className="field" maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
        <Field label={t('Organization')}><input className="field" maxLength={160} value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={form.isPrimary} onChange={(e) => setForm({ ...form, isPrimary: e.target.checked })} /><span>{t('Main contact')}</span></label>
      <div className="btnrow"><button className="btn small" disabled={busy}>{t('Save')}</button><button type="button" className="btn small secondary" onClick={() => onDone(false)}>{t('Cancel')}</button></div>
    </form>
  );
}

function DetailsForm({ v, onDone }: { v: VisitDetail; onDone: (changed: boolean) => void }) {
  const t = useT();
  const [form, setForm] = useState({ company: v.company, sector: v.sector, visitorType: v.visitorType, goals: v.goals ?? '', consultant: v.consultant ?? '', consultantFirm: v.consultantFirm ?? '' });
  const { run, busy } = useRun(() => onDone(true));
  return (
    <form className="visit-form" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/govilnius/visits/${v.id}`, { method: 'PATCH', json: form }), t('Saved')); }}>
      <div className="formgrid">
        <Field label={t('Company')}><input className="field" required maxLength={160} value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} /></Field>
        <Field label={t('Visitor type')}><select className="field" value={form.visitorType} onChange={(e) => setForm({ ...form, visitorType: e.target.value })}>{VISITOR_TYPES.map((x) => <option key={x} value={x}>{t(VISITOR_LABEL[x]!)}</option>)}</select></Field>
        <Field label={t('Sector')}><select className="field" value={form.sector} onChange={(e) => setForm({ ...form, sector: e.target.value })}>{SECTORS.map((x) => <option key={x} value={x}>{t(SECTOR_LABEL[x]!)}</option>)}</select></Field>
        <Field label={t('Consultant')}><input className="field" maxLength={120} value={form.consultant} onChange={(e) => setForm({ ...form, consultant: e.target.value })} /></Field>
        <Field label={t('Consultancy')}><input className="field" maxLength={160} value={form.consultantFirm} onChange={(e) => setForm({ ...form, consultantFirm: e.target.value })} /></Field>
      </div>
      <Field label={t('Goals of the visit')}><textarea className="field visit-short" maxLength={4000} value={form.goals} onChange={(e) => setForm({ ...form, goals: e.target.value })} /></Field>
      <div className="btnrow"><button className="btn small" disabled={busy}>{t('Save')}</button><button type="button" className="btn small secondary" onClick={() => onDone(false)}>{t('Cancel')}</button></div>
    </form>
  );
}

export function VisitPeople({ v, meta, reload }: TabProps) {
  const t = useT();
  const govCan = useGovCan();
  const { run, busy } = useRun(reload);
  const [editing, setEditing] = useState<string | null>(null);
  const [addOrg, setAddOrg] = useState('');
  const available = (meta?.institutions ?? []).filter((o) => !v.institutions.some((i) => i.orgId === o.id));
  const done = (changed: boolean) => { setEditing(null); if (changed) reload(); };
  return (
    <div className="stack">
      <div className="visit-section">
        <div className="between"><h3 className="sectiontitle">{t('Visit details')}</h3>{govCan('visits.edit') && editing !== 'details' && <button type="button" className="textbtn" onClick={() => setEditing('details')}>{t('Edit')}</button>}</div>
        {editing === 'details' ? <DetailsForm v={v} onDone={done} /> : (
          <div className="list">
            <div className="listrow"><span className="muted">{t('Visitor type')}</span><span>{t(VISITOR_LABEL[v.visitorType] ?? v.visitorType)}</span></div>
            {(v.consultant || v.consultantFirm) && <div className="listrow"><span className="muted">{t('Consultant')}</span><span>{[v.consultant, v.consultantFirm].filter(Boolean).join(', ')}</span></div>}
            {v.rfi && <div className="listrow"><span className="muted">RFI</span><span className="mono">{v.rfi.refNo}</span></div>}
            {v.goals && <div className="listrow stackrow"><span className="muted small">{t('Goals of the visit')}</span><p className="visit-pre">{v.goals}</p></div>}
          </div>
        )}
      </div>
      <div className="visit-section">
        <div className="between"><h3 className="sectiontitle">{t('Delegation')}</h3>{govCan('visits.edit') && editing !== 'new' && <button type="button" className="textbtn" onClick={() => setEditing('new')}>+ {t('Add delegate')}</button>}</div>
        {editing === 'new' && <DelegateForm v={v} onDone={done} />}
        {v.delegates.length === 0 && editing !== 'new' && <p className="small muted">{t('No delegates yet.')}</p>}
        <div className="list">
          {v.delegates.map((d) => editing === d.id ? <DelegateForm key={d.id} v={v} d={d} onDone={done} /> : (
            <div key={d.id} className="listrow">
              <div>
                <b>{d.name}</b> {d.isPrimary && <span className="badge info">{t('Main contact')}</span>} {d.registered && <span className="badge ok">{t('Has an account')}</span>}
                <div className="small muted">{[d.title, d.organization, d.email].filter(Boolean).join(' · ')}</div>
              </div>
              {govCan('visits.edit') && (
                <div className="row">
                  <button type="button" className="textbtn" onClick={() => setEditing(d.id)}>{t('Edit')}</button>
                  <button type="button" className="textbtn danger" disabled={busy} onClick={() => { if (confirm(t('Remove this delegate?'))) void run(() => api(`/govilnius/visits/${v.id}/delegates/${d.id}`, { method: 'DELETE' }), t('Removed')); }}>{t('Remove')}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="visit-section">
        <h3 className="sectiontitle">{t('Institutions')}</h3>
        <div className="list">
          {v.institutions.map((i) => (
            <div key={i.orgId} className="listrow">
              <div><b>{i.name}</b> {i.isHost && <span className="badge info">{t('Organizer')}</span>}</div>
              <div className="row">
                <span className={`badge ${i.confirmedAt ? 'ok' : 'warn'}`}>{i.confirmedAt ? t('Confirmed') : t('Waiting')}</span>
                {govCan('institutions.remove') && !i.isHost && <button type="button" className="textbtn danger" disabled={busy}
                  onClick={() => { if (confirm(t('Remove {name} from this visit?', { name: i.name }))) void run(() => api(`/govilnius/visits/${v.id}/institutions/${i.orgId}`, { method: 'DELETE' }), t('Removed')); }}>{t('Remove')}</button>}
              </div>
            </div>
          ))}
        </div>
        {govCan('institutions.add') && available.length > 0 && (
          <div className="row visit-addrow">
            <select className="field" value={addOrg} onChange={(e) => setAddOrg(e.target.value)}><option value="">{t('Choose an institution')}</option>{available.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            <button type="button" className="btn small" disabled={!addOrg || busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/institutions`, { method: 'POST', json: { orgId: addOrg } }), t('Institution invited')).then(() => setAddOrg(''))}>{t('Add')}</button>
          </div>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Approvals

export function VisitApprovals({ v, reload }: TabProps) {
  const t = useT();
  const f = useFormat();
  const govCan = useGovCan();
  const { run, busy } = useRun(reload);
  const [form, setForm] = useState({ location: v.location ?? '', startDate: v.startDate, endDate: v.endDate });
  const pending = v.institutions.filter((i) => !i.confirmedAt);
  const bookings = v.items.filter((i) => BOOKABLE.includes(i.kind));
  const canConfirm = (orgId: string) => govCan('timeplace.confirm') && (v.viewer.internal || v.viewer.orgId === orgId);
  return (
    <div className="stack">
      <div className="visit-section">
        <h3 className="sectiontitle">{t('Dates and place')}</h3>
        {govCan('agenda.edit') ? (
          <form className="visit-form" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/govilnius/visits/${v.id}`, { method: 'PATCH', json: { ...form, location: form.location || null } }), t('Saved')); }}>
            <div className="formgrid three">
              <Field label={t('Place')}><input className="field" maxLength={200} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Field>
              <Field label={t('From')}><input className="field" type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
              <Field label={t('To')}><input className="field" type="date" required value={form.endDate} min={form.startDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
            </div>
            <div className="btnrow"><button className="btn small" disabled={busy}>{t('Save')}</button><span className="small muted">{t('Changing the dates or place asks the other institutions to confirm again.')}</span></div>
          </form>
        ) : <p>{v.location ?? '—'}</p>}
      </div>
      <div className="visit-section">
        <h3 className="sectiontitle">{t('Confirmation by institution')}</h3>
        <div className="list">
          {v.institutions.map((i) => (
            <div key={i.orgId} className="listrow">
              <div><b>{i.name}</b>{i.confirmedAt && <div className="small muted">{t('Confirmed by {name} on {date}', { name: i.confirmedBy ?? '—', date: f.date(i.confirmedAt) })}</div>}</div>
              <div className="row">
                <span className={`badge ${i.confirmedAt ? 'ok' : 'warn'}`}>{i.confirmedAt ? t('Confirmed') : t('Waiting')}</span>
                {!i.confirmedAt && canConfirm(i.orgId) && <button type="button" className="btn small secondary" disabled={busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/institutions/${i.orgId}/confirm`, { method: 'POST' }), t('Confirmed'))}>{t('Mark confirmed')}</button>}
              </div>
            </div>
          ))}
        </div>
        <div className={`notice ${pending.length ? 'warn' : ''}`}>{pending.length ? t('Waiting for: {names}.', { names: pending.map((i) => i.name).join(', ') }) : t('Every institution confirmed the dates and place.')}</div>
      </div>
      <div className="visit-section">
        <h3 className="sectiontitle">{t('Bookings')}</h3>
        {bookings.length === 0 ? <p className="small muted">{t('Add meals, hotels or transport to the agenda to track their bookings here.')}</p> : (
          <div className="list">
            {bookings.map((b) => (
              <div key={b.id} className="listrow">
                <div><b>{b.title}</b><div className="small muted">{t(KIND_LABEL[b.kind] ?? b.kind)} · {f.date(asDate(b.date))}{b.startTime ? ` · ${b.startTime}` : ''}{b.details?.provider ? ` · ${b.details.provider}` : b.details?.name ? ` · ${b.details.name}` : ''}</div></div>
                <div className="row">
                  <span className={`badge ${b.bookingStatus === 'CONFIRMED' ? 'ok' : b.bookingStatus === 'REQUESTED' ? 'warn' : ''}`}>{t(BOOKING_LABEL[b.bookingStatus] ?? b.bookingStatus)}</span>
                  {govCan('bookings.manage') && (
                    <>
                      {b.bookingStatus === 'NOT_REQUESTED' && <button type="button" className="btn small secondary" disabled={busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/items/${b.id}/booking`, { method: 'POST', json: { status: 'REQUESTED' } }))}>{t('Mark requested')}</button>}
                      {b.bookingStatus === 'REQUESTED' && <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/items/${b.id}/booking`, { method: 'POST', json: { status: 'CONFIRMED' } }))}>{t('Mark confirmed')}</button>}
                      {b.bookingStatus !== 'NOT_REQUESTED' && <button type="button" className="textbtn danger" disabled={busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/items/${b.id}/booking`, { method: 'POST', json: { status: 'NOT_REQUESTED' } }))}>{t('Reset')}</button>}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Emails

export function VisitEmails({ v, meta, reload }: TabProps) {
  const t = useT();
  const f = useFormat();
  const { locale } = useLocale();
  const recipients = v.internal?.recipients ?? [];
  const { data: subjects } = useApi<{ subjects: Record<string, { en: string; lt: string }>; link: boolean }>(`/govilnius/visits/${v.id}/email-subjects`);
  const [template, setTemplate] = useState('agenda_update');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<string[]>(() => recipients.filter((r) => r.kind === 'delegate').map((r) => r.key));
  const { run, busy } = useRun(reload);
  const custom = template === 'custom';
  const placeholder = subjects?.subjects[template]?.[locale] ?? '';
  async function send() {
    await run(() => api(`/govilnius/visits/${v.id}/emails`, { method: 'POST', json: { template, subject: subject || null, text: custom ? text : null, recipients: chosen } }), t('Email sent'));
  }
  return (
    <div className="stack">
      <form className="visit-section visit-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <div className="formgrid">
          <Field label={t('Template')}><select className="field" value={template} onChange={(e) => setTemplate(e.target.value)}>{(meta?.emailTemplates ?? ['agenda_update', 'reminder', 'thank_you', 'custom']).map((x) => <option key={x} value={x}>{t(EMAIL_LABEL[x] ?? x)}</option>)}</select></Field>
          <Field label={t('Subject')} hint={custom ? undefined : t('Leave empty to send each person the subject in their language.')}><input className="field" maxLength={200} required={custom} placeholder={placeholder} value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
        </div>
        {custom && <Field label={t('Text')}><textarea className="field" required maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
        {!custom && (template === 'agenda_update' || template === 'reminder') && <p className="small muted">{subjects?.link ? t('The email includes the visitor\'s agenda link.') : t('Share the agenda first to include the visitor\'s link.')}</p>}
        <div className="between"><span className="formlabel">{t('Recipients')}</span>
          <span className="row"><button type="button" className="textbtn" onClick={() => setChosen(recipients.map((r) => r.key))}>{t('All')}</button><button type="button" className="textbtn" onClick={() => setChosen([])}>{t('None')}</button></span></div>
        {recipients.length === 0 ? <p className="small muted">{t('Add delegates with an email address, or institutions with staff, to send emails.')}</p> : (
          <div className="visit-recipients">
            {recipients.map((r) => (
              <label key={r.key} className="check"><input type="checkbox" checked={chosen.includes(r.key)} onChange={(e) => setChosen((c) => e.target.checked ? [...c, r.key] : c.filter((x) => x !== r.key))} />
                <span>{r.name} <small>{[r.kind === 'delegate' ? t('Delegate') : r.org, r.email].filter(Boolean).join(' · ')}</small></span></label>
            ))}
          </div>
        )}
        <div className="btnrow"><button className="btn small" disabled={busy || chosen.length === 0}>{t('Send email')}</button></div>
      </form>
      <div className="visit-section">
        <h3 className="sectiontitle">{t('Sent emails')}</h3>
        {!v.internal?.emails.length ? <p className="small muted">{t('No emails sent yet.')}</p> : (
          <div className="list">
            {v.internal.emails.map((e) => (
              <div key={e.id} className="listrow stackrow">
                <div className="between"><b>{e.subject}</b><span className="small muted">{f.date(e.sentAt)} · {f.time(e.sentAt)}</span></div>
                <div className="small muted">{t(EMAIL_LABEL[e.template] ?? e.template)}{e.sentBy ? ` · ${e.sentBy}` : ''} · {e.recipients.join(', ')}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Tasks

export function VisitTasks({ v, meta, reload }: TabProps) {
  const t = useT();
  const f = useFormat();
  const { run, busy } = useRun(reload);
  const [form, setForm] = useState({ title: '', assignee: '', assigneeLabel: '', dueDate: '' });
  const tasks = v.internal?.tasks ?? [];
  return (
    <div className="stack">
      <form className="visit-section visit-form" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/govilnius/visits/${v.id}/tasks`, { method: 'POST', json: {
        title: form.title, assigneeId: form.assignee && form.assignee !== 'other' ? form.assignee : null, assigneeLabel: form.assignee === 'other' ? form.assigneeLabel : null, dueDate: form.dueDate || null } }), t('Task added'))
        .then((ok) => { if (ok) setForm({ title: '', assignee: '', assigneeLabel: '', dueDate: '' }); }); }}>
        <Field label={t('New task')}><input className="field" required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
        <div className="formgrid three">
          <Field label={t('Assignee')}><select className="field" value={form.assignee} onChange={(e) => setForm({ ...form, assignee: e.target.value })}>
            <option value="">—</option>{(meta?.staff ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}<option value="other">{t('Someone else')}</option></select></Field>
          {form.assignee === 'other' ? <Field label={t('Name')}><input className="field" maxLength={120} value={form.assigneeLabel} onChange={(e) => setForm({ ...form, assigneeLabel: e.target.value })} /></Field> : <span />}
          <Field label={t('Due')}><input className="field" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
        </div>
        <div className="btnrow"><button className="btn small" disabled={busy}>{t('Add task')}</button></div>
      </form>
      {tasks.length === 0 ? <Empty>{t('No tasks yet.')}</Empty> : (
        <div className="list">
          {tasks.map((x) => (
            <div key={x.id} className="listrow">
              <label className="row visit-task"><input type="checkbox" checked={x.done} disabled={busy} onChange={(e) => void run(() => api(`/govilnius/visits/${v.id}/tasks/${x.id}`, { method: 'PATCH', json: { done: e.target.checked } }))} />
                <span className={x.done ? 'visit-done' : ''}>{x.title}<span className="small muted">{[x.assignee, x.dueDate && t('due {date}', { date: f.date(asDate(x.dueDate)) })].filter(Boolean).map((s) => ` · ${s}`).join('')}</span></span></label>
              <button type="button" className="textbtn danger" disabled={busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/tasks/${x.id}`, { method: 'DELETE' }))}>{t('Delete')}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Documents

export function VisitDocuments({ v, reload }: TabProps) {
  const t = useT();
  const f = useFormat();
  const govCan = useGovCan();
  const toast = useToast();
  const { run, busy } = useRun(reload);
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  async function upload() {
    if (!file) return;
    const body = new FormData();
    body.append('file', file);
    const ok = await run(() => api(`/govilnius/visits/${v.id}/documents`, { method: 'POST', body }), t('Document uploaded'));
    if (ok) { setFile(null); setInputKey((k) => k + 1); }
  }
  async function download(id: string) {
    try { const r = await api<{ url: string }>(`/govilnius/visits/${v.id}/documents/${id}`); window.location.assign(r.url); } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="stack">
      {govCan('documents.upload') && (
        <div className="visit-section row">
          <input key={inputKey} type="file" className="field" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button type="button" className="btn small" disabled={!file || busy} onClick={upload}>{t('Upload')}</button>
          <span className="small muted">{t('PDF, Word, Excel, PowerPoint or images, up to 25 MB.')}</span>
        </div>
      )}
      {!v.documents?.length ? <Empty>{t('No documents yet.')}</Empty> : (
        <div className="list">
          {v.documents.map((d) => (
            <div key={d.id} className="listrow">
              <div><b>{d.filename}</b><div className="small muted">{Math.max(1, Math.round(d.sizeBytes / 1024))} KB · {d.uploadedBy ?? '—'} · {f.date(d.createdAt)}</div></div>
              <div className="row">
                <button type="button" className="btn small secondary" onClick={() => void download(d.id)}>{t('Download')}</button>
                {govCan('documents.delete') && <button type="button" className="textbtn danger" disabled={busy} onClick={() => { if (confirm(t('Delete this document?'))) void run(() => api(`/govilnius/visits/${v.id}/documents/${d.id}`, { method: 'DELETE' }), t('Deleted')); }}>{t('Delete')}</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Status

const FLOW = ['RFI_RECEIVED', 'PLANNED', 'IN_PROGRESS', 'AWAITING_FEEDBACK', 'COMPLETED'];
const AUTO: Record<string, string> = {
  PLANNED: 'Institutions get an email asking them to confirm the dates and place.',
  COMPLETED: 'Delegates get a one-question feedback survey by email.',
  CANCELLED: 'Institutions get an email that the visit is cancelled.',
};

export function VisitStatusTab({ v, reload }: TabProps) {
  const t = useT();
  const f = useFormat();
  const govCan = useGovCan();
  const { run, busy } = useRun(reload);
  const [next, setNext] = useState('');
  const [note, setNote] = useState('');
  const current = FLOW.indexOf(v.status);
  const surveys = v.internal?.surveys ?? [];
  return (
    <div className="stack">
      <ol className="visit-timeline">
        {FLOW.map((s, i) => {
          const ev = [...v.statusEvents].reverse().find((e) => e.status === s);
          const state = v.status === 'CANCELLED' ? (ev ? 'done' : '') : i < current ? 'done' : i === current ? 'now' : '';
          return (
            <li key={s} className={state}>
              <b>{t(STATUS_LABEL[s]!)}</b>
              <div className="small muted">{ev ? `${f.date(ev.createdAt)} · ${f.time(ev.createdAt)}${ev.by ? ` · ${ev.by}` : ''}` : '—'}{ev?.note ? ` · ${ev.note}` : ''}</div>
              {AUTO[s] && <div className="small muted">{t(AUTO[s])}</div>}
            </li>
          );
        })}
        {v.status === 'CANCELLED' && <li className="now bad"><b>{t('Cancelled')}</b></li>}
      </ol>
      {govCan('visits.edit') && (
        <form className="visit-section visit-form" onSubmit={(e) => { e.preventDefault(); if (next) void run(() => api(`/govilnius/visits/${v.id}/status`, { method: 'POST', json: { status: next, note: note || null } }), t('Status changed')).then((ok) => { if (ok) { setNext(''); setNote(''); } }); }}>
          <div className="formgrid">
            <Field label={t('Change status')}><select className="field" value={next} onChange={(e) => setNext(e.target.value)}><option value="">—</option>{STATUSES.filter((s) => canMove(v.status, s)).map((s) => <option key={s} value={s}>{t(STATUS_LABEL[s]!)}</option>)}</select></Field>
            <Field label={t('Note')}><input className="field" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
          {next && AUTO[next] && <p className="small muted">{t(AUTO[next])}</p>}
          <div className="btnrow"><button className="btn small" disabled={!next || busy}>{t('Change status')}</button><VisitStatus status={v.status} /></div>
        </form>
      )}
      {v.viewer.internal && surveys.length > 0 && (
        <div className="visit-section">
          <h3 className="sectiontitle">{t('Feedback')} {v.npsScore != null && <span className="badge info">NPS {v.npsScore}</span>}</h3>
          <div className="list">
            {surveys.map((s) => <div key={s.id} className="listrow"><span>{s.delegate ?? '—'}{s.comment && <span className="small muted"> · {s.comment}</span>}</span><span className="badge">{s.respondedAt ? s.nps : t('Waiting')}</span></div>)}
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Costs

export function VisitCosts({ v, meta, reload }: TabProps) {
  const t = useT();
  const f = useFormat();
  const { run, busy } = useRun(reload);
  const [cost, setCost] = useState({ category: 'MEALS', description: '', amountEur: '', paidBy: '' });
  const [hours, setHours] = useState({ userId: '', hours: '', note: '' });
  const d = v.internal;
  if (!d) return null;
  return (
    <div className="stack">
      <div className="metrics">
        <div className="metric"><span>{t('Total')}</span><strong>{eurAmount(d.costTotals.total)}</strong></div>
        {COST_CATEGORIES.filter((c) => d.costTotals.byCategory[c]).map((c) => <div key={c} className="metric"><span>{t(COST_LABEL[c]!)}</span><strong>{eurAmount(d.costTotals.byCategory[c]!)}</strong></div>)}
        <div className="metric"><span>{t('Staff hours')}</span><strong>{d.hoursTotals.total}</strong></div>
      </div>
      <div className="visit-section">
        <h3 className="sectiontitle">{t('Costs')}</h3>
        {d.costs.length === 0 ? <p className="small muted">{t('No costs yet.')}</p> : (
          <div className="list">
            {d.costs.map((c) => (
              <div key={c.id} className="listrow">
                <div><b>{c.description}</b><div className="small muted">{t(COST_LABEL[c.category] ?? c.category)}{c.paidBy ? ` · ${t('paid by {name}', { name: c.paidBy })}` : ''} · {f.date(c.createdAt)}</div></div>
                <div className="row"><b>{eurAmount(c.amountEur)}</b><button type="button" className="textbtn danger" disabled={busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/costs/${c.id}`, { method: 'DELETE' }))}>{t('Delete')}</button></div>
              </div>
            ))}
          </div>
        )}
        <form className="visit-form" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/govilnius/visits/${v.id}/costs`, { method: 'POST', json: { ...cost, amountEur: Math.round(Number(cost.amountEur)), paidBy: cost.paidBy || null } }), t('Cost added'))
          .then((ok) => { if (ok) setCost({ ...cost, description: '', amountEur: '', paidBy: '' }); }); }}>
          <div className="formgrid">
            <Field label={t('Category')}><select className="field" value={cost.category} onChange={(e) => setCost({ ...cost, category: e.target.value })}>{COST_CATEGORIES.map((c) => <option key={c} value={c}>{t(COST_LABEL[c]!)}</option>)}</select></Field>
            <Field label={t('Amount, EUR')}><input className="field" type="number" min={0} step={1} required value={cost.amountEur} onChange={(e) => setCost({ ...cost, amountEur: e.target.value })} /></Field>
            <Field label={t('Description')}><input className="field" required maxLength={200} value={cost.description} onChange={(e) => setCost({ ...cost, description: e.target.value })} /></Field>
            <Field label={t('Paid by')}><input className="field" maxLength={120} value={cost.paidBy} onChange={(e) => setCost({ ...cost, paidBy: e.target.value })} /></Field>
          </div>
          <div className="btnrow"><button className="btn small" disabled={busy}>{t('Add cost')}</button></div>
        </form>
      </div>
      <div className="visit-section">
        <h3 className="sectiontitle">{t('Staff hours')}</h3>
        {d.hoursTotals.byUser.length > 0 && <div className="tags">{d.hoursTotals.byUser.map((h) => <span key={h.userId} className="tag">{h.user ?? '—'}: {h.total} h</span>)}</div>}
        <div className="list">
          {d.hours.map((h) => (
            <div key={h.id} className="listrow">
              <span>{h.user ?? '—'} · {h.hours} h{h.note ? <span className="small muted"> · {h.note}</span> : null}</span>
              <button type="button" className="textbtn danger" disabled={busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/hours/${h.id}`, { method: 'DELETE' }))}>{t('Delete')}</button>
            </div>
          ))}
        </div>
        <form className="visit-form" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/govilnius/visits/${v.id}/hours`, { method: 'POST', json: { userId: hours.userId || undefined, hours: Number(hours.hours), note: hours.note || null } }), t('Hours logged'))
          .then((ok) => { if (ok) setHours({ userId: '', hours: '', note: '' }); }); }}>
          <div className="formgrid three">
            <Field label={t('Person')}><select className="field" value={hours.userId} onChange={(e) => setHours({ ...hours, userId: e.target.value })}><option value="">{t('Me')}</option>{(meta?.staff ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label={t('Hours')}><input className="field" type="number" min={0.25} max={200} step={0.25} required value={hours.hours} onChange={(e) => setHours({ ...hours, hours: e.target.value })} /></Field>
            <Field label={t('Note')}><input className="field" maxLength={300} value={hours.note} onChange={(e) => setHours({ ...hours, note: e.target.value })} /></Field>
          </div>
          <div className="btnrow"><button className="btn small" disabled={busy}>{t('Log hours')}</button></div>
        </form>
      </div>
    </div>
  );
}
