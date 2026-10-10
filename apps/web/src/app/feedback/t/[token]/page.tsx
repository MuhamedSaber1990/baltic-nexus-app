'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import type { FeedbackItem } from '@/lib/feedback';
import { FeedbackForm } from '@/components/feedback-form';
import { Empty, Loading, PageHead } from '@/components/ui';
import { useT } from '@/lib/i18n';

/** Answering from the emailed link; works without signing in. */
export default function Page() {
  const { token } = useParams<{ token: string }>();
  const { data, error, reload } = useApi<FeedbackItem>(`/feedback/t/${token}`);
  const [done, setDone] = useState(false);
  const t = useT();
  return (
    <div style={{ maxWidth: 620, margin: '0 auto' }}>
      <PageHead eyebrow="Baltic Nexus" title={t('Quick feedback')} />
      {error ? <Empty>{error.message}</Empty> : !data ? <Loading /> : done ? <div className="panel"><p>{t('Thank you. You can change your answer from this link until it expires.')}</p><Link href="/dashboard">{t('Go to your dashboard →')}</Link></div>
        : <div className="panel"><FeedbackForm item={data} path={`/feedback/t/${token}`} onDone={() => { setDone(true); reload(); }} /></div>}
    </div>
  );
}
