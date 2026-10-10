'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { ORG_CATEGORIES, TIERS, TIER_NAMES, type Org } from '@/lib/directory';
import { useCan, useSession } from '@/components/providers';
import { Empty, ErrorBox, Loading, PageHead, SignedIn } from '@/components/ui';
import { TrustBadge } from '@/components/trust-badge';
import { VerifiedBadge } from '@/components/verified-badge';

function Search() {
  const t = useT();
  const can = useCan();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [city, setCity] = useState('');
  const [industry, setIndustry] = useState('');
  const [tier, setTier] = useState('');
  const [verified, setVerified] = useState(false);
  const searchable = can('pages.search');
  const params = new URLSearchParams({ ...(q ? { q } : {}), ...(category ? { category } : {}), ...(city ? { city } : {}), ...(industry ? { industry } : {}), ...(tier ? { tier } : {}), ...(verified ? { verified: '1' } : {}) });
  const { data, error } = useApi<Org[]>(searchable ? `/organizations?${params}` : null);
  if (!searchable) return <Empty>{t('Searching organizations is part of approved roles. You can still open an organization someone shares with you and ask to join it.')} <Link href="/organizations/mine">{t('Your organizations')}</Link></Empty>;
  return (
    <div className="stack">
      <div className="toolbar">
        <input id="orgs-q" className="field search" placeholder={t('Search by name or company code')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search organizations')} />
        <select id="orgs-category" className="field" value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('Category')}>
          <option value="">{t('All categories')}</option>{Object.entries(ORG_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select>
        <select id="orgs-tier" className="field" value={tier} onChange={(e) => setTier(e.target.value)} aria-label={t('Trust tier')}>
          <option value="">{t('Any trust tier')}</option>{TIERS.map((k) => <option key={k} value={k}>{t(TIER_NAMES[k])}</option>)}</select>
        <input id="orgs-city" className="field" placeholder={t('City')} value={city} onChange={(e) => setCity(e.target.value)} aria-label={t('City')} />
        <input id="orgs-industry" className="field" placeholder={t('Industry')} value={industry} onChange={(e) => setIndustry(e.target.value)} aria-label={t('Industry')} />
        <label className="row small"><input id="orgs-verified" type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} /> {t('Verified only')}</label>
      </div>
      <ErrorBox error={error} />
      {!data ? <Loading /> : data.length ? <div className="panel list">{data.map((p) => (
        <Link key={p.id} href={`/organizations/${p.slug}`} className="listrow stackrow" style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
          <div className="between"><span><b>{p.name}</b> {p.verifiedAt && <VerifiedBadge kind="organization" compact />}</span>
            <span className="row">{p.unclaimed && <span className="badge unclaimed">{t('Not claimed yet')}</span>}<span className="badge">{t(ORG_CATEGORIES[p.kind] ?? p.kind)}</span><TrustBadge tier={p.trustTier} score={p.trustScore} /></span></div>
          <p className="small muted" style={{ margin: '4px 0 0' }}>{[p.industry, p.city, p.companyCode && `${t('Code')} ${p.companyCode}`, t('{n} on Baltic Nexus', { n: p.memberCount ?? 0 })].filter(Boolean).join(' · ')}</p>
        </Link>))}</div> : <Empty>{t('No organizations match yet.')}</Empty>}
    </div>
  );
}

export default function Page() {
  const t = useT();
  const can = useCan();
  const { me } = useSession();
  return <><PageHead eyebrow={t('Network')} title={t('Organizations')} sub={t('Companies, startups, investment firms, agencies and hubs, with facts checked against public sources.')}
    actions={me?.user ? <><Link className="btn small secondary" href="/organizations/mine">{t('Your organizations')}</Link>{can('pages.create') && <Link className="btn small" href="/organizations/new">{t('Create an organization')}</Link>}</> : undefined} />
    <SignedIn what={t('organizations')}><Search /></SignedIn></>;
}
