'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, useApi } from '@/lib/api';
import { FOLLOW_UP, SHARE_LABELS, type IdeaCard, type IdeaSection } from '@/lib/ideas';
import { useT } from '@/lib/i18n';
import { IdeaSectionsView } from '@/components/idea-sections';
import { IdeaCardView } from '@/components/idea-card';
import { useToast } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn, Status } from '@/components/ui';

interface View { id: string; status: string; note: string | null; card: IdeaCard; sections: IdeaSection[]; withConnection: boolean;
  disclosed: (Record<string, string | null> & { author: { id: string; displayName: string } | null; document: { filename: string; version: number } | null; preferredFollowUp: string }) | null }
const TEXT = ['title', 'companyName', 'website', 'contactEmail', 'contactPhone', 'linkedinUrl', 'patentNumber', 'fullDescription'] as const;

function RequestView() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const t = useT();
  const { data, error } = useApi<View>(`/ideas/requests/${id}`);
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  const d = data.disclosed;
  return (
    <div className="grid2">
      <div className="stack" style={{ minWidth: 0 }}><IdeaCardView c={data.card} /><IdeaSectionsView ideaId={data.card.id} sections={data.sections} /></div>
      <div className="panel stack">
        <Status value={data.status === 'ACCEPTED' ? 'CONFIRMED' : data.status} text={data.status.toLowerCase().replace(/_/g, ' ')} />
        {!d ? <p className="small muted">{data.status === 'PENDING' ? 'Waiting for the author. You’ll get an email and a notification when they answer.' : 'Nothing was shared.'}</p> : <>
          <p className="small muted" style={{ margin: 0 }}>The author chose to share these details with you. They can change this at any time.</p>
          {TEXT.filter((k) => d[k]).map((k) => <div key={k}><div className="formlabel">{SHARE_LABELS[k]}</div>
            {k === 'website' || k === 'linkedinUrl' ? <a href={d[k]!} target="_blank" rel="noreferrer noopener">{d[k]}</a> : k === 'contactEmail' ? <a href={`mailto:${d[k]}`}>{d[k]}</a> : <div style={{ whiteSpace: 'pre-wrap' }}>{d[k]}</div>}</div>)}
          {d.author && <div><div className="formlabel">Author</div><Link href={`/people/${d.author.id}`}>{d.author.displayName}</Link> · <Link href="/messages">{t('You are connected, send a message')}</Link></div>}
          {d.document && <button className="btn small secondary" onClick={async () => { try { window.location.href = (await api<{ url: string }>(`/ideas/requests/${id}/document`)).url; } catch (e) { toast((e as Error).message, 'error'); } }}>Download {d.document.filename}</button>}
          <p className="small">Preferred follow-up: <b>{FOLLOW_UP[d.preferredFollowUp]}</b></p>
        </>}
      </div>
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Idea Panel')} title={t('Request for details')} /><SignedIn what="this request"><RequestView /></SignedIn></>;
}
