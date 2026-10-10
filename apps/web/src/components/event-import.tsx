'use client';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { ErrorBox } from './ui';

export interface ImportedEvent {
  source: 'jsonld' | 'meta'; title: string | null; summary: string | null; imageUrl: string | null; startsAt: string | null; endsAt: string | null;
  venueName: string | null; address: string | null; city: string | null; organizerName: string | null; priceType: 'FREE' | 'PAID' | null;
  format: 'IN_PERSON' | 'ONLINE' | 'HYBRID' | null; canonicalUrl: string | null; topicTags: string[]; audienceTags: string[];
  organizerUrl?: string | null;
  /** The organization already on the platform that matches the page's organizer, if any. */
  matchedOrg?: { id: string; slug: string; name: string; kind: string } | null;
}

/** "Import from a link": reads an event page and hands the found details to the form for review. */
export function EventImport({ onImported }: { onImported: (e: ImportedEvent) => void }) {
  const t = useT();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error>();
  const [found, setFound] = useState<ImportedEvent>();
  async function run(e: FormEvent) {
    e.preventDefault(); setErr(undefined); setBusy(true);
    try { const r = await api<ImportedEvent>('/events/import-url', { method: 'POST', json: { url } }); setFound(r); onImported(r); }
    catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }
  return (
    <form className="panel stack" onSubmit={run} style={{ maxWidth: 820 }}>
      <div>
        <p className="sectiontitle" style={{ margin: 0 }}>{t('Event page link')}</p>
        <p className="small muted" style={{ margin: '4px 0 0' }}>{t('Paste the event page from Luma, Eventbrite, Meetup, Facebook or the organizer’s site. We fill in the form for you to check.')}</p>
      </div>
      <div className="row">
        <input id="import-url" className="field" type="url" required placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1, minWidth: 220 }} aria-label={t('Event page link')} />
        <button className="btn" disabled={busy || !url}>{busy ? t('Reading the page…') : t('Import')}</button>
      </div>
      <ErrorBox error={err} />
      {found && <p className="notice small" style={{ margin: 0 }}>{t('Filled in from the page. Check every field before saving; times are in Vilnius time.')}</p>}
    </form>
  );
}
