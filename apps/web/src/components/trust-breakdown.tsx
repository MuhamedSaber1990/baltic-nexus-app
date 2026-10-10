'use client';
import { useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { SOURCE_NAMES, type TrustSummary } from '@/lib/directory';
import { TrustBadge } from './trust-badge';

/** "Why this score": every rule with its points, the reason and the source behind it. */
export function TrustBreakdown({ slug }: { slug: string }) {
  const t = useT();
  const f = useFormat();
  const { data } = useApi<TrustSummary>(`/organizations/${slug}/trust`);
  if (!data) return null;
  return (
    <div className="panel">
      <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('Trust score')}</p><TrustBadge tier={data.tier} score={data.score} /></div>
      <p className="small muted">{t('Why this score')}{data.computedAt ? ` · ${t('computed {d}', { d: f.date(data.computedAt, { day: 'numeric', month: 'short', year: 'numeric' }) })}` : ''}</p>
      <div className="list">
        {data.breakdown.map((b) => (
          <div key={b.key} className="listrow stackrow">
            <div className="between"><b>{t(b.label)}</b><span className={b.points === b.max ? 'trustpts full' : b.points ? 'trustpts' : 'trustpts none'}>{b.points}/{b.max}</span></div>
            <div className="trustbar" aria-hidden="true"><span style={{ width: `${(b.points / b.max) * 100}%` }} /></div>
            <span className="small muted">{b.reason}{b.source && <> · {b.sourceUrl ? <a href={b.sourceUrl} target="_blank" rel="noopener noreferrer">{t(SOURCE_NAMES[b.source] ?? b.source)} ↗</a> : t(SOURCE_NAMES[b.source] ?? b.source)}</>}</span>
          </div>))}
        {!data.breakdown.length && <p className="small muted">{t('Not scored yet.')}</p>}
      </div>
      {!!data.sources.length && <>
        <p className="sectiontitle" style={{ marginTop: 16 }}>{t('Sources')}</p>
        <div className="list">{data.sources.map((s) => (
          <div key={s.source} className="listrow">
            <span>{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{t(SOURCE_NAMES[s.source] ?? s.source)} ↗</a> : t(SOURCE_NAMES[s.source] ?? s.source)}</span>
            <span className="small muted">{s.lastObservedAt ? f.date(s.lastObservedAt, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</span>
          </div>))}</div>
      </>}
      {data.history.length > 1 && <p className="small muted" style={{ marginBottom: 0 }}>{t('Score history')}: {data.history.slice(0, 8).reverse().map((h) => h.score).join(' → ')}</p>}
    </div>
  );
}
