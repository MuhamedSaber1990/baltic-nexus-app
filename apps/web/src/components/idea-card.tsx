import Link from 'next/link';
import { eur } from '@/lib/format';
import { COUNTRIES, KINDS, PATENT_STATUS, SECTORS, STAGES, type IdeaCard as Card } from '@/lib/ideas';

const amount = (a: Card['amount']) => !a ? null : a.minEur && a.maxEur && a.minEur !== a.maxEur ? `${eur(a.minEur)}–${eur(a.maxEur)}` : eur(a.maxEur ?? a.minEur);

/** The anonymous card: what Investors and Businesses see before the author shares anything. */
export function IdeaCardView({ c, href }: { c: Card; href?: string }) {
  const body = (
    <article className="ideacard">
      <div className="between"><span className="badge info">{KINDS[c.kind]}</span><span className="small muted">{COUNTRIES[c.country]}</span></div>
      <p>{c.summary}</p>
      <div className="tags">
        <span className="tag">{SECTORS[c.sector]}</span>{c.sectorTags.filter((t) => t !== c.sector).map((t) => <span key={t} className="tag">{SECTORS[t]}</span>)}
        {c.stage && <span className="tag">{STAGES[c.stage]}</span>}{c.patentStatus && c.patentStatus !== 'NONE' && <span className="tag">{PATENT_STATUS[c.patentStatus]}</span>}
      </div>
      <div className="small muted" style={{ marginTop: 'auto' }}>
        {c.raising ? `Raising ${amount(c.amount) ?? ''}`.trim() : 'Not raising now'}{c.teamSize ? ` · team of ${c.teamSize}` : ''}
        {c.tractionSummary && <div style={{ marginTop: 4 }}>Traction: {c.tractionSummary}</div>}
        {c.raising && c.useOfFunds && <div style={{ marginTop: 4 }}>Use of funds: {c.useOfFunds}</div>}
      </div>
    </article>
  );
  return href ? <Link href={href} style={{ color: 'inherit', textDecoration: 'none' }}>{body}</Link> : body;
}
