'use client';
import { useParams } from 'next/navigation';
import { apiUrl, useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import type { VisitorAgenda } from '@/lib/visits';
import { useSession } from '@/components/providers';
import { AgendaView } from '@/components/agenda-view';
import { Empty, Loading } from '@/components/ui';

/** The visitor's agenda from the secret link; no account needed. */
export default function Page() {
  const t = useT();
  const { token } = useParams<{ token: string }>();
  const { me } = useSession();
  const { data, error } = useApi<VisitorAgenda>(`/vip/${token}`);
  return (
    <div className="agenda-page">
      {error ? <Empty>{t('This agenda link is not valid any more. Ask the visit team for a new one.')}</Empty> : !data ? <Loading />
        : <AgendaView agenda={data} signIn={!me?.user} pdfHref={(lang) => apiUrl(`/vip/${token}/pdf?lang=${lang}`)} calendarHref={apiUrl(`/vip/${token}/agenda.ics`)} />}
    </div>
  );
}
