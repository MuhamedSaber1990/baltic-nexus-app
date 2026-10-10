'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiUrl, useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import type { VisitorAgenda } from '@/lib/visits';
import { AgendaView } from '@/components/agenda-view';
import { ErrorBox, Loading, SignedIn } from '@/components/ui';

/** A visit agenda for a delegate who has a Baltic Nexus account. */
export default function Page() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi<VisitorAgenda>(`/me/visits/${id}`);
  return (
    <SignedIn what={t('your visit')}>
      <div className="agenda-page">
        <p className="noprint"><Link href="/visits" className="textbtn">← {t('Your visits')}</Link></p>
        <ErrorBox error={error} />
        {!data ? (!error && <Loading />) : <AgendaView agenda={data} pdfHref={(lang) => apiUrl(`/me/visits/${id}/pdf?lang=${lang}`)} />}
      </div>
    </SignedIn>
  );
}
