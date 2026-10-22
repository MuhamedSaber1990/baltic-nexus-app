'use client';
import { useState, type FormEvent } from 'react';
import { useApi } from '@/lib/api';
import { fromLocalInput, toLocalInput } from '@/lib/format';
import { useSession } from './providers';
import { useT } from '@/lib/i18n';
import { Chips, ErrorBox, Field } from './ui';
import { CitySelect } from './event-filters';

export interface EventInput {
  title: string; summary: string; startsAt: string; endsAt: string; venueName: string; address: string; city: string; format: string; language: string;
  audienceTags: string[]; topicTags: string[]; visibility: 'PUBLIC' | 'PRIVATE'; capacity: number | null; waitlistEnabled: boolean;
  registrationClosesAt: string | null; guestListVisibility: 'ATTENDEES' | 'ORGANIZER_ONLY'; organizerPageId: string | null; canonicalUrl: string | null;
}

const EMPTY: EventInput = { title: '', summary: '', startsAt: '', endsAt: '', venueName: '', address: '', city: 'Vilnius', format: 'IN_PERSON', language: 'en', audienceTags: [], topicTags: [],
  visibility: 'PUBLIC', capacity: null, waitlistEnabled: true, registrationClosesAt: null, guestListVisibility: 'ATTENDEES', organizerPageId: null, canonicalUrl: null };

/** Create or edit a native event. Times are entered in local time and stored as UTC. */
export function EventForm({ initial, submitLabel, editing, onSubmit }: { initial?: Partial<EventInput>; submitLabel: string; editing?: boolean; onSubmit: (v: Record<string, unknown>) => Promise<void> }) {
  const { me } = useSession();
  const t = useT();
  const { data: meta } = useApi<{ audiences: string[]; topics: string[] }>('/events/meta');
  const [v, setV] = useState<EventInput>({ ...EMPTY, ...initial,
    startsAt: initial?.startsAt ? toLocalInput(initial.startsAt) : '', endsAt: initial?.endsAt ? toLocalInput(initial.endsAt) : '',
    registrationClosesAt: initial?.registrationClosesAt ? toLocalInput(initial.registrationClosesAt) : null });
  const [err, setErr] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const set = (k: keyof EventInput) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(undefined); setBusy(true);
    try {
      await onSubmit({
        title: v.title, summary: v.summary || undefined, startsAt: fromLocalInput(v.startsAt), endsAt: fromLocalInput(v.endsAt),
        venueName: v.venueName || undefined, address: v.address || undefined, city: v.city, format: v.format, language: v.language, audienceTags: v.audienceTags, topicTags: v.topicTags,
        visibility: v.visibility, capacity: v.capacity, waitlistEnabled: v.waitlistEnabled, guestListVisibility: v.guestListVisibility,
        registrationClosesAt: v.registrationClosesAt ? fromLocalInput(v.registrationClosesAt) : null, canonicalUrl: v.canonicalUrl || null,
        ...(editing ? {} : { organizerPageId: v.organizerPageId }),
      });
    } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="stack">
      <div className="formgrid">
        <Field label="Title"><input id="ev-title" className="field" required minLength={3} maxLength={200} value={v.title} onChange={set('title')} /></Field>
        {!editing && <Field label="Organized by"><select id="ev-page" className="field" value={v.organizerPageId ?? ''} onChange={(e) => setV({ ...v, organizerPageId: e.target.value || null })}>
          <option value="">{me?.user?.displayName ?? 'Me'}</option>{me?.pages?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
        <Field label="Starts (Vilnius time)"><input id="ev-start" className="field" type="datetime-local" required value={v.startsAt} onChange={set('startsAt')} /></Field>
        <Field label="Ends"><input id="ev-end" className="field" type="datetime-local" required value={v.endsAt} onChange={set('endsAt')} /></Field>
        <Field label="Venue"><input id="ev-venue" className="field" value={v.venueName} onChange={set('venueName')} placeholder="For example: Tech Zity" /></Field>
        <Field label="Address"><input id="ev-address" className="field" value={v.address} onChange={set('address')} placeholder="Street and number" /></Field>
        <Field label="City"><CitySelect id="ev-city" value={v.city} onChange={(city) => setV({ ...v, city, ...(city === 'Online' ? { format: 'ONLINE' } : {}) })} /></Field>
        <Field label="Format"><select id="ev-format" className="field" value={v.format} onChange={set('format')}><option value="IN_PERSON">In person</option><option value="HYBRID">Hybrid</option><option value="ONLINE">Online</option></select></Field>
        <Field label="Language"><select id="ev-lang" className="field" value={v.language} onChange={set('language')}><option value="en">English</option><option value="lt">Lithuanian</option><option value="lv">Latvian</option><option value="et">Estonian</option></select></Field>
      </div>
      <Field label={t('Event page link (optional)')}><input id="ev-url" className="field" type="url" placeholder="https://" value={v.canonicalUrl ?? ''} onChange={set('canonicalUrl')} /></Field>
      <Field label="Description"><textarea id="ev-summary" className="field" maxLength={2000} value={v.summary} onChange={set('summary')} /></Field>
      <div><span className="formlabel">Audience</span><Chips options={meta?.audiences ?? []} value={v.audienceTags} onChange={(a) => setV({ ...v, audienceTags: a.slice(0, 6) })} /></div>
      <div><span className="formlabel">Topics (up to 4)</span><Chips options={(meta?.topics ?? []).filter((t) => t !== 'Other')} value={v.topicTags} onChange={(t) => setV({ ...v, topicTags: t.slice(0, 4) })} /></div>

      <p className="sectiontitle" style={{ marginBottom: 0 }}>Registration</p>
      <div className="formgrid">
        <Field label="Places" hint="Leave empty for no limit"><input id="ev-capacity" className="field" type="number" min={1} value={v.capacity ?? ''} onChange={(e) => setV({ ...v, capacity: e.target.value ? Number(e.target.value) : null })} /></Field>
        <Field label="Registration closes (optional)"><input id="ev-closes" className="field" type="datetime-local" value={v.registrationClosesAt ?? ''} onChange={(e) => setV({ ...v, registrationClosesAt: e.target.value || null })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={v.waitlistEnabled} onChange={(e) => setV({ ...v, waitlistEnabled: e.target.checked })} /><span>Keep a waitlist when full; the next person gets a freed place automatically</span></label>
      <label className="check"><input type="checkbox" checked={v.visibility === 'PRIVATE'} onChange={(e) => setV({ ...v, visibility: e.target.checked ? 'PRIVATE' : 'PUBLIC' })} />
        <span>Private event: not listed; people join with an invitation or a single-use access code</span></label>
      <label className="check"><input type="checkbox" checked={v.guestListVisibility === 'ORGANIZER_ONLY'} onChange={(e) => setV({ ...v, guestListVisibility: e.target.checked ? 'ORGANIZER_ONLY' : 'ATTENDEES' })} />
        <span>Keep the guest list to organizers (attendees won’t see each other)</span></label>
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn" disabled={busy || !v.title || !v.startsAt || !v.endsAt}>{submitLabel}</button></div>
    </form>
  );
}
