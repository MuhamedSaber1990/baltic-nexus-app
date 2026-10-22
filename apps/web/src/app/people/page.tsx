'use client';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { ROLE_NAMES, type Person } from '@/lib/directory';
import { PersonRow } from '@/components/person-row';
import { useCan } from '@/components/providers';
import { Empty, ErrorBox, Loading, PageHead, SignedIn } from '@/components/ui';
import { useT } from '@/lib/i18n';

interface Taxonomy { interests: string[]; goals: { key: string; label: string }[] }

function People() {
  const can = useCan();
  const t = useT();
  const [f, setF] = useState({ q: '', type: '', interest: '', goal: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const allowed = can('people.search');
  const { data: tax } = useApi<Taxonomy>('/meta/taxonomy');
  const { data, error } = useApi<Person[]>(allowed ? `/people?${qs}` : null);
  const goals = Object.fromEntries((tax?.goals ?? []).map((g) => [g.key, t(g.label)]));
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  if (!allowed) return <Empty>{t('People search is for approved Investors and Businesses. You can meet people on the guest lists of events you attend.')}</Empty>;
  return (
    <>
      <div className="toolbar">
        <input id="people-q" className="field search" placeholder={t('Search names, headlines or companies')} value={f.q} onChange={set('q')} aria-label={t('Search people')} />
        <select id="people-type" className="field" value={f.type} onChange={set('type')} aria-label={t('Role')}><option value="">{t('All roles')}</option>{Object.entries(ROLE_NAMES).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select>
        <select id="people-interest" className="field" value={f.interest} onChange={set('interest')} aria-label={t('Interest')}><option value="">{t('All interests')}</option>{tax?.interests.map((i) => <option key={i} value={i}>{t(i)}</option>)}</select>
        <select id="people-goal" className="field" value={f.goal} onChange={set('goal')} aria-label={t('Goal')}><option value="">{t('Any goal')}</option>{tax?.goals.map((g) => <option key={g.key} value={g.key}>{t(g.label)}</option>)}</select>
      </div>
      <ErrorBox error={error} />
      {!data ? <Loading /> : data.length ? <div className="panel list">{data.map((p) => <PersonRow key={p.id} p={p} goals={goals} />)}</div>
        : <Empty>{t('No one matches yet. Only people who finished setup and allow discovery appear here.')}</Empty>}
    </>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Network')} title={t('People')} sub={t('Investors, businesses, startups and entrepreneurs in Lithuania.')} /><SignedIn what="people"><People /></SignedIn></>;
}
