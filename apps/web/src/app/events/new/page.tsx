'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { EventForm } from '@/components/event-form';
import { EventImport, type ImportedEvent } from '@/components/event-import';
import { EventShareForm } from '@/components/event-share-form';
import { EventSubmitForm } from '@/components/event-submit-form';
import { useCan, useSession, useToast } from '@/components/providers';
import { Loading, PageHead } from '@/components/ui';
import { Icon } from '@/components/icon';

type Mode = 'share' | 'own';

function AddEvent() {
  const t = useT();
  const { me } = useSession();
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('share');
  const [imported, setImported] = useState<{ n: number; e: ImportedEvent } | null>(null);
  if (!me) return <Loading />;
  if (!me.user) return (
    <div className="stack">
      <p className="notice" style={{ maxWidth: 820 }}>{t('Sign in to add an event from a link or to run your own event with registration.')} <Link href="/login?returnTo=/events/new">{t('Sign in')}</Link></p>
      <EventSubmitForm />
    </div>);
  const native = can('events.create');
  const direct = can('events.createDirect');
  return (
    <div className="stack">
      <div className="addevent-modes" role="tablist" aria-label={t('How do you want to add the event?')}>
        <button type="button" role="tab" aria-selected={mode === 'share'} className={mode === 'share' ? 'active' : ''} onClick={() => setMode('share')}>
          <Icon name="link" size={20} /><span><b>{t('Share an event from a link')}</b><small>{t('Someone else organizes it. We read the page and credit the organizer.')}</small></span>
        </button>
        {native && <button type="button" role="tab" aria-selected={mode === 'own'} className={mode === 'own' ? 'active' : ''} onClick={() => setMode('own')}>
          <Icon name="ticket" size={20} /><span><b>{t('Create your own event')}</b><small>{t('You organize it here, with registration, guest list and check-in.')}</small></span>
        </button>}
      </div>

      {mode === 'share' ? <>
        <EventImport onImported={(e) => setImported((p) => ({ n: (p?.n ?? 0) + 1, e }))} />
        {imported ? <EventShareForm key={imported.n} imported={imported.e} onSaved={(r) => {
          toast(r.status === 'PUBLISHED' ? t('The event is listed.') : t('Sent for review. An admin checks it before it is listed.'));
          router.push(`/events/${r.id}`);
        }} /> : <p className="small muted" style={{ margin: 0 }}>{t('Paste the link first; you check the details and the organizer before saving.')}</p>}
      </> : (
        <div className="panel" style={{ maxWidth: 820 }}>
          {!direct && <p className="notice">{t('An admin approves your event before it is listed. You can already share codes and invitations meanwhile.')}</p>}
          <EventForm submitLabel={direct ? t('Publish event') : t('Send for approval')} onSubmit={async (v) => {
            const e = await api<{ id: string }>('/events/native', { method: 'POST', json: v });
            toast(direct ? t('Published.') : t('Sent for approval.')); router.push(`/events/${e.id}/manage`);
          }} />
        </div>
      )}
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Events')} title={t('Add an event')} sub={t('Share an event happening in Lithuania or online, or create your own. Times are in Lithuanian time.')} /><AddEvent /></>;
}
