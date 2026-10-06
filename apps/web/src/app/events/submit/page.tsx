'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { Chips, ErrorBox, Field, PageHead } from '@/components/ui';
import { fromLocalInput } from '@/lib/format';

export default function SubmitEvent() {
  const { data: meta } = useApi<{ audiences: string[]; topics: string[] }>('/events/meta');
  const [f, setF] = useState({ title: '', organizerName: '', city: 'Vilnius', start: '', end: '', venueName: '', canonicalUrl: '', format: 'IN_PERSON', priceType: 'FREE',
    audienceTags: [] as string[], topicTags: [] as string[], summary: '', language: 'en', submitterEmail: '', permission: false, website: '' });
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

  if (done) return <div className="panel" style={{ maxWidth: 640 }}><h2>Thanks, your event is waiting for review</h2><p className="muted">An admin checks every submission before it appears in the Events Hub. We email you at {f.submitterEmail} if anything is unclear.</p></div>;
  return (
    <>
      <PageHead eyebrow="Organizers" title="Submit an event" sub="Only event facts are published, with a link back to your page. Facebook or LinkedIn event links are fine." />
      <form className="panel" style={{ maxWidth: 760 }} onSubmit={submit}>
        <Field label="Event title"><input className="field" required value={f.title} onChange={set('title')} /></Field>
        <div className="formgrid">
          <Field label="Organizer"><input className="field" required value={f.organizerName} onChange={set('organizerName')} /></Field>
          <Field label="City"><select className="field" value={f.city} onChange={set('city')}><option>Vilnius</option><option>Riga</option><option>Tallinn</option></select></Field>
          <Field label="Starts (local time)"><input className="field" type="datetime-local" required value={f.start} onChange={set('start')} /></Field>
          <Field label="Ends (optional)"><input className="field" type="datetime-local" value={f.end} onChange={set('end')} /></Field>
          <Field label="Venue or online link"><input className="field" value={f.venueName} onChange={set('venueName')} /></Field>
          <Field label="Public event page"><input className="field" type="url" required placeholder="https://" value={f.canonicalUrl} onChange={set('canonicalUrl')} /></Field>
          <Field label="Format"><select className="field" value={f.format} onChange={set('format')}><option value="IN_PERSON">In person</option><option value="ONLINE">Online</option><option value="HYBRID">Hybrid</option></select></Field>
          <Field label="Price"><select className="field" value={f.priceType} onChange={set('priceType')}><option value="FREE">Free</option><option value="PAID">Paid</option></select></Field>
          <Field label="Language"><select className="field" value={f.language} onChange={set('language')}><option value="en">English</option><option value="lt">Lithuanian</option><option value="lv">Latvian</option><option value="et">Estonian</option></select></Field>
          <Field label="Your email"><input className="field" type="email" required value={f.submitterEmail} onChange={set('submitterEmail')} /></Field>
        </div>
        <span className="formlabel">Who is it for</span>{meta && <Chips options={meta.audiences} value={f.audienceTags} onChange={(audienceTags) => setF({ ...f, audienceTags })} />}
        <span className="formlabel">Topics (up to 4)</span>{meta && <Chips options={meta.topics} value={f.topicTags} onChange={(topicTags) => setF({ ...f, topicTags: topicTags.slice(0, 4) })} />}
        <Field label="Short description"><textarea className="field" maxLength={600} value={f.summary} onChange={set('summary')} /></Field>
        <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden' }}>
          <label>Leave this empty<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></label>
        </div>
        <label className="check" style={{ marginTop: 14 }}><input type="checkbox" checked={f.permission} onChange={(e) => setF({ ...f, permission: e.target.checked })} /><span>I organize this event or have permission to submit it.</span></label>
        <p className="small muted">We use your email only to ask about this submission. See the <a href="/privacy">privacy notice</a>.</p>
        <ErrorBox error={err} />
        <div className="btnrow"><button className="btn" type="submit">Submit for review</button></div>
      </form>
    </>
  );
}
