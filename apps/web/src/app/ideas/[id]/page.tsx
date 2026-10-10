'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import type { IdeaCard, IdeaSection } from '@/lib/ideas';
import { useT } from '@/lib/i18n';
import { IdeaSectionsView } from '@/components/idea-sections';
import { IdeaCardView } from '@/components/idea-card';
import { IdeaRequest } from '@/components/idea-request';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';

type View = IdeaCard & { isAuthor: boolean; myRequest: { id: string; status: string } | null; canRequest: boolean; sections: IdeaSection[] };

function Idea() {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  const { data, error, reload } = useApi<View>(`/ideas/${id}`);
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  return (
    <div className="grid2">
      <div className="stack" style={{ minWidth: 0 }}><IdeaCardView c={data} /><IdeaSectionsView ideaId={id} sections={data.sections} author={data.isAuthor} /></div>
      <div className="panel">{data.isAuthor ? <><p className="small">{t('This is your idea. Others see the card and the unlocked sections; locked sections show only their title.')}</p><Link className="btn" href={`/ideas/${id}/manage`}>{t('Manage idea')}</Link></>
        : <IdeaRequest ideaId={id} myRequest={data.myRequest} canRequest={data.canRequest} onDone={reload} />}</div>
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Idea Panel')} title={t('Anonymous idea')} /><SignedIn what="this idea"><Idea /></SignedIn></>;
}
