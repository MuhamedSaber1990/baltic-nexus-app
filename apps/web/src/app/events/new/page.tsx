'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { EventForm, type EventInput } from '@/components/event-form';
import { EventImport, type ImportedEvent } from '@/components/event-import';
import { EventSubmitForm } from '@/components/event-submit-form';
import { useCan, useSession, useToast } from '@/components/providers';
import { Loading, PageHead } from '@/components/ui';

const nativeInitial = (e: ImportedEvent): Partial<EventInput> => ({
  title: e.title ?? '', summary: e.summary ?? '', startsAt: e.startsAt ?? '', endsAt: e.endsAt ?? (e.startsAt ? new Date(new Date(e.startsAt).getTime() + 2 * 3600_000).toISOString() : ''),
  venueName: e.venueName ?? '', address: e.address ?? '', format: e.format ?? 'IN_PERSON', topicTags: e.topicTags.filter((x) => x !== 'Other').slice(0, 4), audienceTags: e.audienceTags.slice(0, 6),
  canonicalUrl: e.canonicalUrl ?? '',
});

function AddEvent() {
  const t = useT();
  const { me } = useSession();
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const [prefill, setPrefill] = useState<{ n: number; e: ImportedEvent } | null>(null);
  if (!me) return <Loading />;
  const signedIn = !!me.user;
  const native = signedIn && can('events.create');
  const direct = can('events.createDirect');
  return (
    <div className="stack">
      {signedIn ? <EventImport onImported={(e) => setPrefill((p) => ({ n: (p?.n ?? 0) + 1, e }))} />
        : <p className="notice" style={{ maxWidth: 820 }}>{t('Sign in to import an event from a link, or to run registration with a guest list.')} <Link href="/login?returnTo=/events/new">{t('Sign in')}</Link></p>}
      {native ? (
        <div className="panel" style={{ maxWidth: 820 }}>
          {!direct && <p className="notice">{t('An admin approves your event before it is listed. You can already share codes and invitations meanwhile.')}</p>}
          <EventForm key={prefill?.n ?? 0} initial={prefill ? nativeInitial(prefill.e) : undefined} submitLabel={direct ? t('Publish event') : t('Send for approval')} onSubmit={async (v) => {
            const e = await api<{ id: string }>('/events/native', { method: 'POST', json: v });
            toast(direct ? t('Published.') : t('Sent for approval.')); router.push(`/events/${e.id}/manage`);
          }} />
        </div>
      ) : <EventSubmitForm key={prefill?.n ?? 0} initial={{ ...(prefill?.e ?? {}), submitterEmail: me.user?.email ?? '' }} />}
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Events')} title={t('Add an event')} sub={t('Import it from a link or fill in the form. Events take place in Vilnius; times are in Vilnius time.')} /><AddEvent /></>;
}
