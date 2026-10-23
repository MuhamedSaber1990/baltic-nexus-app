'use client';
import { useDeferredValue, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import {
  asDate, BOOKABLE, BOOKING_LABEL, daysBetween, DETAIL_KEYS, DETAIL_LABEL, KIND_ICON, KIND_LABEL, KINDS, TIER_LABEL,
  type AgendaItem, type LinkedEvent, type LinkedOrg, type LinkedPerson, type VisitDetail,
} from '@/lib/visits';
import { useGovCan, useToast } from './providers';
import { useRun } from './visit-ui';
import { Field } from './ui';

type Picked = { org: Pick<LinkedOrg, 'id' | 'name'> | null; person: Pick<LinkedPerson, 'id' | 'name'> | null; event: Pick<LinkedEvent, 'id' | 'title'> | null };
interface Lookup {
  organizations: { id: string; name: string; kind: string; city: string | null; trustTier: string }[];
  people: { id: string; name: string; headline: string | null }[];
  events: { id: string; title: string; startsAt: string; venueName: string | null; city: string }[];
}

/** Search the platform for an organization, a person or an event to link to an agenda item. */
function LinkPicker({ value, onChange }: { value: Picked; onChange: (v: Picked) => void }) {
  const t = useT();
  const f = useFormat();
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q.trim());
  const { data } = useApi<Lookup>(dq.length >= 2 ? `/govilnius/lookup?q=${encodeURIComponent(dq)}` : null);
  const show = dq.length >= 2 && data;
  return (
    <div className="visit-picker">
      <span className="formlabel">{t('Link to the platform')}</span>
      <div className="tags">
        {value.org && <span className="tag">▤ {value.org.name} <button type="button" className="textbtn danger" onClick={() => onChange({ ...value, org: null })} aria-label={t('Remove')}>×</button></span>}
        {value.person && <span className="tag">◉ {value.person.name} <button type="button" className="textbtn danger" onClick={() => onChange({ ...value, person: null })} aria-label={t('Remove')}>×</button></span>}
        {value.event && <span className="tag">▦ {value.event.title} <button type="button" className="textbtn danger" onClick={() => onChange({ ...value, event: null })} aria-label={t('Remove')}>×</button></span>}
      </div>
      <input className="field" placeholder={t('Search organizations, people or events')} aria-label={t('Search organizations, people or events')} value={q} onChange={(e) => setQ(e.target.value)} />
      {show && (
        <div className="visit-results">
          {data.organizations.map((o) => <button type="button" key={o.id} onClick={() => { onChange({ ...value, org: o }); setQ(''); }}>▤ {o.name} <span className="small muted">{[o.city, t(TIER_LABEL[o.trustTier] ?? o.trustTier)].filter(Boolean).join(' · ')}</span></button>)}
          {data.people.map((p) => <button type="button" key={p.id} onClick={() => { onChange({ ...value, person: p }); setQ(''); }}>◉ {p.name} <span className="small muted">{p.headline}</span></button>)}
          {data.events.map((e) => <button type="button" key={e.id} onClick={() => { onChange({ ...value, event: e }); setQ(''); }}>▦ {e.title} <span className="small muted">{f.date(e.startsAt)}</span></button>)}
          {!data.organizations.length && !data.people.length && !data.events.length && <span className="small muted">{t('Nothing found.')}</span>}
        </div>
      )}
    </div>
  );
}

/** Add or edit an agenda item, with fields for its kind. */
function ItemForm({ v, item, date, onDone }: { v: VisitDetail; item?: AgendaItem; date?: string; onDone: (changed: boolean) => void }) {
  const t = useT();
  const internal = v.viewer.internal;
  const [form, setForm] = useState(() => ({
    date: item?.date ?? date ?? v.startDate, startTime: item?.startTime ?? '', endTime: item?.endTime ?? '', kind: item?.kind ?? 'MEETING', title: item?.title ?? '',
    location: item?.location ?? '', ownerOrgId: item?.ownerOrgId ?? '', publicNote: item?.publicNote ?? '', internalNote: item?.internalNote ?? '', vipVisible: item?.vipVisible ?? true,
    details: { ...(item?.details ?? {}) } as Record<string, string>,
  }));
  const [links, setLinks] = useState<Picked>(() => ({ org: item?.linkedOrg ?? null, person: item?.linkedPerson ?? null, event: item?.linkedEvent ?? null }));
  const { run, busy } = useRun(() => onDone(true));
  const set = (k: string, val: string | boolean) => setForm((s) => ({ ...s, [k]: val }));
  const keys = DETAIL_KEYS[form.kind] ?? [];
  async function save() {
    const body = {
      date: form.date, startTime: form.startTime || null, endTime: form.endTime || null, kind: form.kind, title: form.title, location: form.location || null,
      ownerOrgId: form.ownerOrgId || null, publicNote: form.publicNote || null, vipVisible: form.vipVisible,
      ...(internal ? { internalNote: form.internalNote || null } : {}),
      details: keys.length ? Object.fromEntries(keys.filter((k) => form.details[k]?.trim()).map((k) => [k, form.details[k]!.trim()])) : null,
      linkedOrgId: links.org?.id ?? null, linkedUserId: links.person?.id ?? null, linkedEventId: links.event?.id ?? null,
    };
    await run(() => item ? api(`/govilnius/visits/${v.id}/items/${item.id}`, { method: 'PATCH', json: body }) : api(`/govilnius/visits/${v.id}/items`, { method: 'POST', json: body }),
      item ? t('Agenda item saved') : t('Agenda item added'));
  }
  return (
    <form className="visit-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="formgrid three">
        <Field label={t('Date')}><input className="field" type="date" required value={form.date} onChange={(e) => set('date', e.target.value)} /></Field>
        <Field label={t('Starts')}><input className="field" type="time" value={form.startTime} onChange={(e) => set('startTime', e.target.value)} /></Field>
        <Field label={t('Ends')}><input className="field" type="time" value={form.endTime} onChange={(e) => set('endTime', e.target.value)} /></Field>
      </div>
      <div className="formgrid">
        <Field label={t('Kind')}>
          <select className="field" value={form.kind} onChange={(e) => set('kind', e.target.value)}>{KINDS.map((k) => <option key={k} value={k}>{t(KIND_LABEL[k]!)}</option>)}</select>
        </Field>
        <Field label={t('Host institution')}>
          <select className="field" value={form.ownerOrgId} onChange={(e) => set('ownerOrgId', e.target.value)}>
            <option value="">—</option>{v.institutions.map((i) => <option key={i.orgId} value={i.orgId}>{i.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label={t('Title')}><input className="field" required maxLength={200} value={form.title} onChange={(e) => set('title', e.target.value)} /></Field>
      <Field label={t('Place')}><input className="field" maxLength={200} value={form.location} onChange={(e) => set('location', e.target.value)} /></Field>
      {keys.length > 0 && (
        <div className="formgrid">
          {keys.map((k) => <Field key={k} label={t(DETAIL_LABEL[k] ?? k)}><input className="field" maxLength={200} value={form.details[k] ?? ''}
            onChange={(e) => setForm((s) => ({ ...s, details: { ...s.details, [k]: e.target.value } }))} /></Field>)}
        </div>
      )}
      <LinkPicker value={links} onChange={setLinks} />
      <Field label={t('Note for the visitor')}><textarea className="field visit-short" maxLength={1000} value={form.publicNote} onChange={(e) => set('publicNote', e.target.value)} /></Field>
      {internal && <Field label={t('Internal note (never shown to the visitor)')}><textarea className="field visit-short" maxLength={2000} value={form.internalNote} onChange={(e) => set('internalNote', e.target.value)} /></Field>}
      <label className="check"><input type="checkbox" checked={form.vipVisible} onChange={(e) => set('vipVisible', e.target.checked)} /><span>{t('Show on the visitor\'s agenda')}</span></label>
      <div className="btnrow">
        <button className="btn small" disabled={busy}>{item ? t('Save') : t('Add')}</button>
        <button type="button" className="btn small secondary" onClick={() => onDone(false)}>{t('Cancel')}</button>
      </div>
    </form>
  );
}

function ItemRow({ v, item, reload }: { v: VisitDetail; item: AgendaItem; reload: () => void }) {
  const t = useT();
  const govCan = useGovCan();
  const [editing, setEditing] = useState(false);
  const { run, busy } = useRun(reload);
  if (editing) return <ItemForm v={v} item={item} onDone={(changed) => { setEditing(false); if (changed) reload(); }} />;
  const facts = (DETAIL_KEYS[item.kind] ?? []).filter((k) => item.details?.[k]).map((k) => `${t(DETAIL_LABEL[k] ?? k)}: ${item.details![k]}`);
  return (
    <div className={`slot ${item.vipVisible ? '' : 'pending'}`}>
      <div className="time">{item.startTime ?? '—'}{item.endTime && <><br />{item.endTime}</>}</div>
      <div>
        <b>{KIND_ICON[item.kind]} {item.title}</b>
        <div className="small muted">{[t(KIND_LABEL[item.kind] ?? item.kind), item.location, item.ownerOrg].filter(Boolean).join(' · ')}</div>
        {facts.length > 0 && <div className="small">{facts.join(' · ')}</div>}
        <div className="tags visit-linktags">
          {item.linkedOrg && <span className="tag">▤ {item.linkedOrg.name} · {t(TIER_LABEL[item.linkedOrg.trustTier] ?? '')}</span>}
          {item.linkedPerson && <span className="tag">◉ {item.linkedPerson.name}{item.linkedPerson.organization ? `, ${item.linkedPerson.organization}` : ''}</span>}
          {item.linkedEvent && <span className="tag">▦ {item.linkedEvent.title}</span>}
          {!item.vipVisible && <span className="tag">{t('Hidden from the visitor')}</span>}
        </div>
        {item.publicNote && <div className="small">{item.publicNote}</div>}
        {item.internalNote && <div className="small visit-internal"><b>{t('Internal')}:</b> {item.internalNote}</div>}
        {govCan('agenda.edit') && (
          <div className="row visit-actions">
            <button type="button" className="textbtn" onClick={() => setEditing(true)}>{t('Edit')}</button>
            <button type="button" className="textbtn danger" disabled={busy} onClick={() => { if (confirm(t('Delete this agenda item?'))) void run(() => api(`/govilnius/visits/${v.id}/items/${item.id}`, { method: 'DELETE' }), t('Deleted')); }}>{t('Delete')}</button>
          </div>
        )}
      </div>
      {BOOKABLE.includes(item.kind) ? <span className={`badge ${item.bookingStatus === 'CONFIRMED' ? 'ok' : item.bookingStatus === 'REQUESTED' ? 'warn' : ''}`}>{t(BOOKING_LABEL[item.bookingStatus] ?? item.bookingStatus)}</span> : <span />}
    </div>
  );
}

/** Proposals from institutions: the Lead approves or rejects; institutions propose. */
function Proposals({ v, reload }: { v: VisitDetail; reload: () => void }) {
  const t = useT();
  const f = useFormat();
  const govCan = useGovCan();
  const { run, busy } = useRun(reload);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ date: v.startDate, startTime: '', title: '', location: '', note: '', orgId: '' });
  const pending = v.proposals.filter((p) => p.status === 'PENDING');
  const decided = v.proposals.filter((p) => p.status !== 'PENDING').slice(0, 5);
  if (!govCan('agenda.propose') && !v.proposals.length) return null;
  return (
    <div className="visit-section">
      <div className="between">
        <h3 className="sectiontitle">{t('Proposals')} {pending.length > 0 && <span className="badge warn">{pending.length}</span>}</h3>
        {govCan('agenda.propose') && !open && <button type="button" className="btn small secondary" onClick={() => setOpen(true)}>{t('Propose an item')}</button>}
      </div>
      {open && (
        <form className="visit-form" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/govilnius/visits/${v.id}/proposals`, { method: 'POST', json: { ...form, startTime: form.startTime || null, orgId: form.orgId || null } }), t('Proposal sent to the Lead')).then((ok) => { if (ok) { setOpen(false); setForm((s) => ({ ...s, title: '', note: '', location: '' })); } }); }}>
          <div className="formgrid three">
            <Field label={t('Date')}><input className="field" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
            <Field label={t('Starts')}><input className="field" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} /></Field>
            {v.viewer.internal ? (
              <Field label={t('From institution')}>
                <select className="field" value={form.orgId} onChange={(e) => setForm({ ...form, orgId: e.target.value })}><option value="">{t('Visit team')}</option>{v.institutions.filter((i) => !i.isHost).map((i) => <option key={i.orgId} value={i.orgId}>{i.name}</option>)}</select>
              </Field>
            ) : <span />}
          </div>
          <Field label={t('Title')}><input className="field" required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label={t('Place')}><input className="field" maxLength={200} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Field>
          <Field label={t('Note for the Lead')}><textarea className="field visit-short" maxLength={1000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <div className="btnrow"><button className="btn small" disabled={busy}>{t('Send proposal')}</button><button type="button" className="btn small secondary" onClick={() => setOpen(false)}>{t('Cancel')}</button></div>
        </form>
      )}
      {pending.length === 0 && !open && <p className="small muted">{t('No proposals waiting.')}</p>}
      {[...pending, ...decided].map((p) => (
        <div key={p.id} className={`slot ${p.status === 'PENDING' ? 'pending' : ''}`}>
          <div className="time">{f.date(asDate(p.date), { day: 'numeric', month: 'short' })}<br />{p.startTime}</div>
          <div>
            <b>{p.title}</b>
            <div className="small muted">{[p.org, p.location, p.proposedBy && t('by {name}', { name: p.proposedBy })].filter(Boolean).join(' · ')}</div>
            {p.note && <div className="small">{p.note}</div>}
            {p.status === 'PENDING' && govCan('agenda.approve') && (
              <div className="row visit-actions">
                <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/proposals/${p.id}/approve`, { method: 'POST' }), t('Approved and added to the agenda'))}>{t('Approve')}</button>
                <button type="button" className="btn small danger" disabled={busy} onClick={() => void run(() => api(`/govilnius/visits/${v.id}/proposals/${p.id}/reject`, { method: 'POST' }), t('Rejected'))}>{t('Reject')}</button>
              </div>
            )}
          </div>
          <span className={`badge ${p.status === 'APPROVED' ? 'ok' : p.status === 'REJECTED' ? 'bad' : 'warn'}`}>{t(p.status === 'APPROVED' ? 'Approved' : p.status === 'REJECTED' ? 'Rejected' : 'Waiting')}</span>
        </div>
      ))}
    </div>
  );
}

/** Marks the agenda final and sends the visitor their link; the link is shown once. */
function Share({ v, reload }: { v: VisitDetail; reload: () => void }) {
  const t = useT();
  const f = useFormat();
  const toast = useToast();
  const [link, setLink] = useState<string | null>(null);
  const { run, busy } = useRun(reload);
  async function share() {
    if (v.shared && !confirm(t('Send a new link? The old link stops working.'))) return;
    await run(async () => { const r = await api<{ link: string; sentTo: number }>(`/govilnius/visits/${v.id}/share`, { method: 'POST' }); setLink(r.link); },
      t('The agenda was shared with the delegation'));
  }
  return (
    <div className="notice visit-share">
      <div className="between">
        <span>{v.shared && v.agendaFinalAt ? t('Agenda shared on {date}. The visitor sees only items marked for them.', { date: f.date(v.agendaFinalAt) }) : t('The agenda is not shared with the visitor yet.')}</span>
        <button type="button" className="btn small" disabled={busy} onClick={share}>{v.shared ? t('Send a new link') : t('Finalise and share')}</button>
      </div>
      {link && (
        <div className="row visit-linkbox">
          <input className="field mono" readOnly value={link} onFocus={(e) => e.target.select()} />
          <button type="button" className="btn small secondary" onClick={() => { void navigator.clipboard?.writeText(link); toast(t('Link copied')); }}>{t('Copy')}</button>
          <span className="small">{t('Shown once. Delegates with an email address got it by email.')}</span>
        </div>
      )}
    </div>
  );
}

/** The Agenda tab: day blocks, inline editing, proposals and sharing. */
export function VisitAgenda({ v, reload }: { v: VisitDetail; reload: () => void }) {
  const t = useT();
  const f = useFormat();
  const govCan = useGovCan();
  const [adding, setAdding] = useState<string | null>(null);
  const days = [...new Set([...daysBetween(v.startDate, v.endDate), ...v.items.map((i) => i.date)])].sort();
  return (
    <div className="stack">
      {govCan('agenda.approve') && <Share v={v} reload={reload} />}
      {days.map((d) => {
        const items = v.items.filter((i) => i.date === d);
        return (
          <section key={d} className="visit-day">
            <div className="between">
              <h3 className="sectiontitle">{f.date(asDate(d), { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
              {govCan('agenda.edit') && adding !== d && <button type="button" className="textbtn" onClick={() => setAdding(d)}>+ {t('Add item')}</button>}
            </div>
            {adding === d && <ItemForm v={v} date={d} onDone={(changed) => { setAdding(null); if (changed) reload(); }} />}
            {items.length === 0 && adding !== d && <p className="small muted">{t('Nothing planned for this day.')}</p>}
            {items.map((i) => <ItemRow key={i.id} v={v} item={i} reload={reload} />)}
          </section>
        );
      })}
      <Proposals v={v} reload={reload} />
    </div>
  );
}
