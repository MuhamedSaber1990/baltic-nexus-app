'use client';
import Link from 'next/link';
import { COUNTRIES, SECTORS, STAGES, type Card } from '@/lib/deals';
import { eur } from '@/lib/format';

export function amountText(c: Card) {
  if (!c.amount) return 'Not currently fundraising';
  return c.amount.mode === 'RANGE' && c.amount.maxEur !== c.amount.minEur ? `${eur(c.amount.minEur)}–${eur(c.amount.maxEur)} sought` : `${eur(c.amount.minEur)} sought`;
}

export function AnonCard({ c, href }: { c: Card; href?: string }) {
  const glyph = SECTORS[c.primarySector]?.[0] ?? '·';
  return (
    <article className="card">
      <div className="datebox" style={{ fontSize: 18, fontFamily: 'var(--font-head)', fontWeight: 700 }}>{glyph}</div>
      <div>
        <h3>{href ? <Link href={href}>{c.shortSummary}</Link> : c.shortSummary}</h3>
        {c.traction && <p className="desc">{c.traction.summary}{c.traction.metricValue ? ` · ${c.traction.metricLabel} ${c.traction.metricValue}${c.traction.period ? ` (${c.traction.period})` : ''}` : ''} <span className="badge">{c.traction.verified ? 'Checked' : 'Startup-reported'}</span></p>}
        <div className="tags">
          <span className="tag place">HQ {COUNTRIES[c.headquartersCountry]}</span>
          {c.incorporationCountry !== c.headquartersCountry && <span className="tag place">Inc. {COUNTRIES[c.incorporationCountry]}</span>}
          <span className="tag">{SECTORS[c.primarySector]}</span>
          {c.sectorTags.map((t) => <span key={t} className="tag">{SECTORS[t]}</span>)}
        </div>
      </div>
      <div className="cardright">
        <b className="small">{amountText(c)}</b>
        <span className="mono">{c.stage ? STAGES[c.stage]?.toUpperCase() : ''}</span>
        {c.fundraisingStatus !== 'CURRENTLY_FUNDRAISING' && <span className="badge">Not raising now</span>}
        {href && <Link className="textbtn" href={href}>View details ↗</Link>}
      </div>
    </article>
  );
}
