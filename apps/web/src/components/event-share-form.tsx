'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { fromLocalInput, toLocalInput } from '@/lib/format';
import type { ImportedEvent } from './event-import';
import { useCan } from './providers';
import { Chips, ErrorBox, Field } from './ui';
import { CitySelect } from './event-filters';
import { Icon } from './icon';

type OrgRef = { id: string; slug: string; name: string; kind: string };
type Organizer = { mode: 'existing'; org: OrgRef } | { mode: 'new'; name: string; url: string };

/** Choose who organizes the event: an organization already on the platform, or a new page for the organizer the event page named. */
function OrganizerPicker({ value, onChange }: { value: Organizer; onChange: (o: Organizer) => void }) {
  const t = useT();
  const can = useCan();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const { data: found } = useApi<OrgRef[]>(open && q.trim().length >= 2 && can('pages.search') ? `/organizations?q=${encodeURIComponent(q.trim())}` : null);
  return (
    <div className="organizer-box">
      <span className="formlabel">{t('Organizer')}</span>
      {value.mode === 'existing' ? (
        <div className="organizer-current">
          <Icon name="building" size={18} />
          <span><Link href={`/organizations/${value.org.slug}`} target="_blank"><b>{value.org.name}</b></Link><br /><span className="small muted">{t('Already on Baltic Nexus. The event will appear on its page.')}</span></span>
        </div>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          <p className="small muted" style={{ margin: 0 }}>{t('This organizer is not on Baltic Nexus yet. We create a basic page with this name and website; the organization can claim it later.')}</p>
          <div className="formgrid">
            <Field label={t('Organizer name')}><input id="org-name" className="field" required minLength={2} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} /></Field>
            <Field label={t('Organizer website (optional)')}><input id="org-url" className="field" type="url" placeholder="https://" value={value.url} onChange={(e) => onChange({ ...value, url: e.target.value })} /></Field>
          </div>
        </div>
      )}
      {can('pages.search') && (open ? (
        <div className="stack" style={{ gap: 6, marginTop: 8 }}>
          <input className="field" autoFocus placeholder={t('Search organizations on Baltic Nexus')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search organizations on Baltic Nexus')} />
          {found && <ul className="organizer-results">{found.slice(0, 6).map((o) => (
            <li key={o.id}><button type="button" onClick={() => { onChange({ mode: 'existing', org: o }); setOpen(false); }}>{o.name}</button></li>))}
            {found.length === 0 && <li className="small muted">{t('No organization found. Keep the new page instead.')}</li>}</ul>}
          <button type="button" className="textbtn" onClick={() => setOpen(false)}>{t('Cancel')}</button>
        </div>
      ) : <button type="button" className="textbtn" style={{ marginTop: 8 }} onClick={() => setOpen(true)}>{value.mode === 'existing' ? t('Choose another organization') : t('It is already on Baltic Nexus? Choose it')}</button>)}
    </div>
  );
}

/** Review an imported event and save it as a listing credited to its organizer. Admins keep listings accurate. */
export function EventShareForm({ imported, onSaved }: { imported: ImportedEvent; onSaved: (r: { id: string; status: string }) => void }) {
  const t = useT();
  const { data: meta } = useApi<{ audiences: string[]; topics: string[] }>('/events/meta');
  const [f, setF] = useState({
    title: imported.title ?? '', start: imported.startsAt ? toLocalInput(imported.startsAt) : '', end: imported.endsAt ? toLocalInput(imported.endsAt) : '',
    venueName: imported.venueName ?? '', address: imported.address ?? '', canonicalUrl: imported.canonicalUrl ?? '',
    city: imported.city ?? (imported.format === 'ONLINE' ? 'Online' : 'Vilnius'),
    format: imported.format ?? 'IN_PERSON', priceType: imported.priceType ?? 'UNKNOWN', language: 'en',
    audienceTags: imported.audienceTags.slice(0, 6), topicTags: imported.topicTags.filter((x) => x !== 'Other').slice(0, 4), summary: (imported.summary ?? '').slice(0, 2000),
  });
  const [organizer, setOrganizer] = useState<Organizer>(imported.matchedOrg ? { mode: 'existing', org: imported.matchedOrg }
    : { mode: 'new', name: imported.organizerName ?? '', url: imported.organizerUrl ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error>();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined); setBusy(true);
    try {
      const r = await api<{ id: string; status: string }>('/events/import', { method: 'POST', json: {
        title: f.title, summary: f.summary || undefined, startsAt: fromLocalInput(f.start), endsAt: f.end ? fromLocalInput(f.end) : undefined,
        venueName: f.venueName || undefined, address: f.address || undefined, city: f.city, canonicalUrl: f.canonicalUrl, format: f.format, priceType: f.priceType, language: f.language,
        audienceTags: f.audienceTags, topicTags: f.topicTags,
        ...(organizer.mode === 'existing' ? { organizerOrgId: organizer.org.id } : { organizer: { name: organizer.name, url: organizer.url || null } }),
      } });
      onSaved(r);
    } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }

  return (
    <form className="panel" style={{ maxWidth: 820 }} onSubmit={submit}>
      <OrganizerPicker value={organizer} onChange={setOrganizer} />
      <Field label={t('Event title')}><input id="share-title" className="field" required minLength={3} value={f.title} onChange={set('title')} /></Field>
      <div className="formgrid">
        <Field label={t('Starts (Vilnius time)')}><input id="share-start" className="field" type="datetime-local" required value={f.start} onChange={set('start')} /></Field>
        <Field label={t('Ends (optional)')}><input id="share-end" className="field" type="datetime-local" value={f.end} onChange={set('end')} /></Field>
        <Field label={t('Venue or online link')}><input id="share-venue" className="field" value={f.venueName} onChange={set('venueName')} /></Field>
        <Field label={t('Address')}><input id="share-address" className="field" value={f.address} onChange={set('address')} /></Field>
        <Field label={t('City')}><CitySelect id="share-city" value={f.city} onChange={(city) => setF({ ...f, city, ...(city === 'Online' ? { format: 'ONLINE' as const } : {}) })} /></Field>
        <Field label={t('Public event page')}><input id="share-url" className="field" type="url" required placeholder="https://" value={f.canonicalUrl} onChange={set('canonicalUrl')} /></Field>
        <Field label={t('Format')}><select className="field" value={f.format} onChange={set('format')}><option value="IN_PERSON">{t('In person')}</option><option value="ONLINE">{t('Online')}</option><option value="HYBRID">{t('Hybrid')}</option></select></Field>
        <Field label={t('Price')}><select className="field" value={f.priceType} onChange={set('priceType')}><option value="FREE">{t('Free')}</option><option value="PAID">{t('Paid')}</option><option value="UNKNOWN">{t('Not stated')}</option></select></Field>
        <Field label={t('Language')}><select className="field" value={f.language} onChange={set('language')}><option value="en">{t('English')}</option><option value="lt">{t('Lithuanian')}</option><option value="lv">{t('Latvian')}</option><option value="et">{t('Estonian')}</option></select></Field>
      </div>
      <span className="formlabel">{t('Who is it for')}</span>{meta && <Chips options={meta.audiences} value={f.audienceTags} onChange={(audienceTags) => setF({ ...f, audienceTags })} />}
      <span className="formlabel">{t('Topics (up to 4)')}</span>{meta && <Chips options={meta.topics} value={f.topicTags} onChange={(topicTags) => setF({ ...f, topicTags: topicTags.slice(0, 4) })} />}
      <Field label={t('Short description')}><textarea id="share-summary" className="field" maxLength={2000} value={f.summary} onChange={set('summary')} /></Field>
      <p className="small muted">{t('The event is listed with a link back to its page. People can say they are going; Baltic Nexus admins keep the details up to date.')}</p>
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn" type="submit" disabled={busy}>{t('Add the event')}</button></div>
    </form>
  );
}
