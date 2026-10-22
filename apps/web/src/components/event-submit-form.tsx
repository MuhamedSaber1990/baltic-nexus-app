'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { fromLocalInput, toLocalInput } from '@/lib/format';
import { Chips, ErrorBox, Field } from './ui';
import { CitySelect } from './event-filters';

export interface SubmissionInitial {
  title?: string | null; organizerName?: string | null; startsAt?: string | null; endsAt?: string | null; venueName?: string | null; canonicalUrl?: string | null;
  format?: string | null; priceType?: string | null; summary?: string | null; audienceTags?: string[]; topicTags?: string[]; submitterEmail?: string | null;
}

/** Submit an event for listing; an admin reviews it before it appears. */
export function EventSubmitForm({ initial = {} }: { initial?: SubmissionInitial }) {
  const t = useT();
  const { data: meta } = useApi<{ audiences: string[]; topics: string[] }>('/events/meta');
  const [f, setF] = useState({ title: initial.title ?? '', organizerName: initial.organizerName ?? '', city: 'Vilnius',
    start: initial.startsAt ? toLocalInput(initial.startsAt) : '', end: initial.endsAt ? toLocalInput(initial.endsAt) : '', venueName: initial.venueName ?? '',
    canonicalUrl: initial.canonicalUrl ?? '', format: initial.format ?? 'IN_PERSON', priceType: initial.priceType ?? 'FREE',
    audienceTags: initial.audienceTags ?? [], topicTags: (initial.topicTags ?? []).slice(0, 4), summary: (initial.summary ?? '').slice(0, 600), language: 'en',
    submitterEmail: initial.submitterEmail ?? '', permission: false, website: '' });
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<Error>();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined);
    try {
      await api('/events/submissions', { method: 'POST', json: {
        title: f.title, organizerName: f.organizerName, city: f.city, startsAt: f.start ? fromLocalInput(f.start) : undefined, endsAt: f.end ? fromLocalInput(f.end) : undefined,
        venueName: f.venueName || undefined, canonicalUrl: f.canonicalUrl, format: f.format, priceType: f.priceType, audienceTags: f.audienceTags, topicTags: f.topicTags,
        summary: f.summary || undefined, language: f.language, submitterEmail: f.submitterEmail, permissionConfirmed: f.permission || undefined, website: f.website || undefined } });
      setDone(true);
    } catch (x) { setErr(x as Error); }
  }

  if (done) return <div className="panel" style={{ maxWidth: 640 }}><h2>{t('Thanks, your event is waiting for review')}</h2><p className="muted">{t('An admin checks every submission before it appears in the Events Hub. We email you at {email} if anything is unclear.', { email: f.submitterEmail })}</p></div>;
  return (
    <form className="panel" style={{ maxWidth: 820 }} onSubmit={submit}>
      <p className="notice">{t('Your event is listed after an admin reviews it. Only event facts are published, with a link back to the event page.')}</p>
      <Field label={t('Event title')}><input id="sub-title" className="field" required value={f.title} onChange={set('title')} /></Field>
      <div className="formgrid">
        <Field label={t('Organizer')}><input id="sub-org" className="field" required value={f.organizerName} onChange={set('organizerName')} /></Field>
        <Field label={t('City')}><CitySelect id="sub-city" value={f.city} onChange={(city) => setF({ ...f, city, ...(city === 'Online' ? { format: 'ONLINE' } : {}) })} /></Field>
        <Field label={t('Starts (Vilnius time)')}><input id="sub-start" className="field" type="datetime-local" required value={f.start} onChange={set('start')} /></Field>
        <Field label={t('Ends (optional)')}><input id="sub-end" className="field" type="datetime-local" value={f.end} onChange={set('end')} /></Field>
        <Field label={t('Venue or online link')}><input id="sub-venue" className="field" value={f.venueName} onChange={set('venueName')} /></Field>
        <Field label={t('Public event page')}><input id="sub-url" className="field" type="url" required placeholder="https://" value={f.canonicalUrl} onChange={set('canonicalUrl')} /></Field>
        <Field label={t('Format')}><select className="field" value={f.format} onChange={set('format')}><option value="IN_PERSON">{t('In person')}</option><option value="ONLINE">{t('Online')}</option><option value="HYBRID">{t('Hybrid')}</option></select></Field>
        <Field label={t('Price')}><select className="field" value={f.priceType} onChange={set('priceType')}><option value="FREE">{t('Free')}</option><option value="PAID">{t('Paid')}</option></select></Field>
        <Field label={t('Language')}><select className="field" value={f.language} onChange={set('language')}><option value="en">{t('English')}</option><option value="lt">{t('Lithuanian')}</option><option value="lv">{t('Latvian')}</option><option value="et">{t('Estonian')}</option></select></Field>
        <Field label={t('Your email')}><input id="sub-email" className="field" type="email" required value={f.submitterEmail} onChange={set('submitterEmail')} /></Field>
      </div>
      <span className="formlabel">{t('Who is it for')}</span>{meta && <Chips options={meta.audiences} value={f.audienceTags} onChange={(audienceTags) => setF({ ...f, audienceTags })} />}
      <span className="formlabel">{t('Topics (up to 4)')}</span>{meta && <Chips options={meta.topics} value={f.topicTags} onChange={(topicTags) => setF({ ...f, topicTags: topicTags.slice(0, 4) })} />}
      <Field label={t('Short description')}><textarea id="sub-summary" className="field" maxLength={600} value={f.summary} onChange={set('summary')} /></Field>
      <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden' }}>
        <label>Leave this empty<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></label>
      </div>
      <label className="check" style={{ marginTop: 14 }}><input type="checkbox" checked={f.permission} onChange={(e) => setF({ ...f, permission: e.target.checked })} /><span>{t('I organize this event or have permission to submit it.')}</span></label>
      <p className="small muted">{t('We use your email only to ask about this submission.')} <Link href="/privacy">{t('Privacy notice')}</Link></p>
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn" type="submit">{t('Submit for review')}</button></div>
    </form>
  );
}
