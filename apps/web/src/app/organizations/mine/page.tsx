'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { ORG_CATEGORIES, type Tier } from '@/lib/directory';
import { useCan } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { TrustBadge } from '@/components/trust-badge';

interface Mine { id: string; role: string; status: string; page: { id: string; slug: string; name: string; kind: string; status: string; trustTier: Tier; trustScore: number | null; verifiedAt: string | null } }

function MineList() {
  const t = useT();
  const { data } = useApi<Mine[]>('/organizations/mine');
  if (!data) return <Loading />;
  if (!data.length) return <Empty>{t('You are not linked to an organization yet. Open your company’s page and choose “I work here”.')}</Empty>;
  return (
    <div className="panel list">{data.map((m) => (
      <div key={m.id} className="listrow">
        <span><Link href={`/organizations/${m.page.slug}`}><b>{m.page.name}</b></Link><span className="small muted"> · {t(ORG_CATEGORIES[m.page.kind] ?? m.page.kind)}</span></span>
        <span className="row">
          <TrustBadge tier={m.page.trustTier} score={m.page.trustScore} />
          {m.role === 'ADMIN' && m.status === 'ACTIVE' && <Link className="btn small secondary" href={`/organizations/${m.page.slug}/manage`}>{t('Manage')}</Link>}
          {m.status === 'REQUESTED' && <Status value="PENDING" text={t('Waiting for approval')} />}
          {m.page.status !== 'ACTIVE' && <Status value="PAUSED" text={t('Suspended')} />}
        </span>
      </div>))}</div>
  );
}

export default function Page() {
  const t = useT();
  const can = useCan();
  return <><PageHead eyebrow={t('Organizations')} title={t('Your organizations')} sub={t('Organizations your profile is linked to, and requests waiting for approval.')}
    actions={can('pages.create') ? <Link className="btn small" href="/organizations/new">{t('Create an organization')}</Link> : undefined} />
    <SignedIn what={t('your organizations')}><MineList /></SignedIn></>;
}
