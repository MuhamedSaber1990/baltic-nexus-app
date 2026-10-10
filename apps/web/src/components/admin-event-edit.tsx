'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { fromLocalInput, toLocalInput } from '@/lib/format';
import { useToast } from './providers';
import { ErrorBox, Field } from './ui';

export interface AdminEditable {
  id: string; title: string; summary: string | null; startsAt: string; endsAt: string | null; venueName: string | null; address: string | null;
  format: string; priceType: string; canonicalUrl: string | null; status?: string; organizerPage?: { slug: string; name: string } | null; organizerName: string | null;
}
type OrgRef = { id: string; name: string; slug: string };

/** Admins correct a listing (often after a report): details, link, status and the organizer organization. */
export function AdminEventEdit({ e, onSaved, onCancel }: { e: AdminEditable; onSaved: () => void; onCancel: () => void }) {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({ title: e.title, summary: e.summary ?? '', start: toLocalInput(e.startsAt), end: e.endsAt ? toLocalInput(e.endsAt) : '',
    venueName: e.venueName ?? '', address: e.address ?? '', format: e.format, priceType: e.priceType, canonicalUrl: e.canonicalUrl ?? '', status: e.status ?? 'PUBLISHED' });
  const [org, setOrg] = useState<OrgRef | null>(null);
  const [q, setQ] = useState('');
  const { data: found } = useApi<OrgRef[]>(q.trim().length >= 2 ? `/organizations?q=${encodeURIComponent(q.trim())}` : null);
  const [err, setErr] = useState<Error>();
  const set = (k: keyof typeof f) => (x: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: x.target.value });

  async function save(x: React.FormEvent) {
    x.preventDefault(); setErr(undefined);
    try {
      await api(`/admin/events/${e.id}`, { method: 'PATCH', json: {
        title: f.title, summary: f.summary || null, startsAt: fromLocalInput(f.start), endsAt: f.end ? fromLocalInput(f.end) : null, venueName: f.venueName || null,
        address: f.address || null, format: f.format, priceType: f.priceType, canonicalUrl: f.canonicalUrl || null, status: f.status, ...(org ? { organizerPageId: org.id } : {}),
      } });
      toast(t('Saved.')); onSaved();
    } catch (y) { setErr(y as Error); }
  }

  return (
    <form className="panel admin-edit" onSubmit={save}>
      <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('Edit as admin')}</p><button type="button" className="textbtn" onClick={onCancel}>{t('Cancel')}</button></div>
      <Field label={t('Event title')}><input className="field" required minLength={3} value={f.title} onChange={set('title')} /></Field>
      <div className="formgrid">
        <Field label={t('Starts (Vilnius time)')}><input className="field" type="datetime-local" required value={f.start} onChange={set('start')} /></Field>
        <Field label={t('Ends (optional)')}><input className="field" type="datetime-local" value={f.end} onChange={set('end')} /></Field>
        <Field label={t('Venue or online link')}><input className="field" value={f.venueName} onChange={set('venueName')} /></Field>
        <Field label={t('Address')}><input className="field" value={f.address} onChange={set('address')} /></Field>
        <Field label={t('Public event page')}><input className="field" type="url" value={f.canonicalUrl} onChange={set('canonicalUrl')} /></Field>
        <Field label={t('Status')}><select className="field" value={f.status} onChange={set('status')}>
          <option value="PUBLISHED">{t('Published')}</option><option value="PENDING_REVIEW">{t('Waiting for review')}</option><option value="UNPUBLISHED">{t('Unpublished')}</option><option value="CANCELLED">{t('Cancelled')}</option></select></Field>
        <Field label={t('Format')}><select className="field" value={f.format} onChange={set('format')}><option value="IN_PERSON">{t('In person')}</option><option value="ONLINE">{t('Online')}</option><option value="HYBRID">{t('Hybrid')}</option></select></Field>
        <Field label={t('Price')}><select className="field" value={f.priceType} onChange={set('priceType')}><option value="FREE">{t('Free')}</option><option value="PAID">{t('Paid')}</option><option value="UNKNOWN">{t('Not stated')}</option></select></Field>
      </div>
      <Field label={t('Short description')}><textarea className="field" maxLength={800} value={f.summary} onChange={set('summary')} /></Field>
      <Field label={t('Organizer organization')} hint={t('Now: {name}', { name: org?.name ?? e.organizerPage?.name ?? e.organizerName ?? t('none') })}>
        <input className="field" placeholder={t('Search organizations on Baltic Nexus')} value={q} onChange={(x) => setQ(x.target.value)} />
      </Field>
      {q.trim().length >= 2 && found && <ul className="organizer-results">{found.slice(0, 6).map((o) => (
        <li key={o.id}><button type="button" onClick={() => { setOrg(o); setQ(''); }}>{o.name}</button></li>))}
        {found.length === 0 && <li className="small muted">{t('No organization found.')}</li>}</ul>}
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn" type="submit">{t('Save changes')}</button></div>
    </form>
  );
}
