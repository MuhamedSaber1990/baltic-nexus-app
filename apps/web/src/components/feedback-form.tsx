'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { OUTCOMES, type FeedbackItem } from '@/lib/feedback';
import { useToast } from './providers';
import { Field, Stars } from './ui';
import { useFormat, useT } from '@/lib/i18n';

/** One feedback request: the question, and the person's own answer, which they can change until it expires. */
export function FeedbackForm({ item, path, onDone }: { item: FeedbackItem; path: string; onDone?: () => void }) {
  const toast = useToast();
  const t = useT();
  const f = useFormat();
  const a = item.answer;
  const [rating, setRating] = useState(a?.rating ?? 0);
  const [comment, setComment] = useState(a?.comment ?? '');
  const [share, setShare] = useState(a?.shareWithOrganizer ?? true);
  const [contacts, setContacts] = useState(a?.usefulContacts?.toString() ?? '');
  const [outcome, setOutcome] = useState(a?.outcome ?? '');
  const [busy, setBusy] = useState(false);
  const event = item.kind === 'EVENT';
  const title = !event && item.subject.title.startsWith('Meeting with ') ? t('Meeting with {name}', { name: item.subject.title.slice('Meeting with '.length) }) : item.subject.title;
  async function save() {
    setBusy(true);
    try {
      await api(path, { method: 'POST', json: { rating, comment: comment || undefined, ...(event ? { shareWithOrganizer: share, usefulContacts: contacts ? Number(contacts) : undefined } : { outcome: outcome || undefined }) } });
      toast(t('Thanks, your answer is saved.')); onDone?.();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  }
  return (
    <div className="stack">
      <div><b>{title}</b><div className="small muted">{f.date(item.subject.startsAt)} · {f.time(item.subject.startsAt)}{item.subject.venueName ? ` · ${item.subject.venueName}` : ''}</div></div>
      {item.expired ? <p className="small muted">{a ? t('You rated it {n} of 5.', { n: a.rating }) : t('This request has expired.')}</p> : <>
        <div><span className="formlabel">{event ? t('How was it?') : t('How useful was the meeting?')}</span><Stars value={rating} onChange={setRating} /></div>
        {event ? <Field label={t('How many useful people did you meet? (optional)')}><input id={`contacts-${item.id}`} className="field" type="number" min={0} max={1000} value={contacts} onChange={(e) => setContacts(e.target.value)} style={{ maxWidth: 120 }} /></Field>
          : <Field label={t('What came out of it? (optional)')}><select id={`outcome-${item.id}`} className="field" value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value="">{t('Choose')}</option>{Object.entries(OUTCOMES).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></Field>}
        <Field label={t('Anything to add? (optional)')}><textarea id={`comment-${item.id}`} className="field" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        {event && <label className="check"><input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /><span>{t('Let the organizers read my comment (always without my name)')}</span></label>}
        <p className="small muted" style={{ margin: 0 }}>{event ? t('Organizers see only totals once at least three people answer, and comments without names.') : t('The other person never sees your answer.')} {t('Baltic Nexus admins can read every answer.')}</p>
        <div className="btnrow" style={{ marginTop: 0 }}><button className="btn" disabled={!rating || busy} onClick={save}>{a ? t('Update answer') : t('Send')}</button></div>
      </>}
    </div>
  );
}
