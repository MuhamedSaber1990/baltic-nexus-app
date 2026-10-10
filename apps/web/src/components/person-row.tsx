import Link from 'next/link';
import { ROLE_NAMES, type Person } from '@/lib/directory';
import { VerifiedBadge } from './verified-badge';

/** One person in a search result or guest list. */
export function PersonRow({ p, goals }: { p: Person; goals?: Record<string, string> }) {
  const page = p.pageMemberships[0];
  return (
    <Link href={`/people/${p.id}`} className="listrow" style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
      <div className="between"><span><b>{p.displayName}</b>{(p.verifiedInvestor ?? !!p.verifiedInvestorAt) && <> <VerifiedBadge compact /></>}</span><span className="badge">{ROLE_NAMES[p.accountType] ?? p.accountType}</span></div>
      <p className="small" style={{ margin: '4px 0' }}>{p.profile?.headline ?? ''}{page ? `${p.profile?.headline ? ' · ' : ''}${page.title ? `${page.title}, ` : ''}${page.page.name}` : ''}{p.profile?.city ? ` · ${p.profile.city}` : ''}</p>
      {!!p.profile?.goals.length && goals && <p className="small muted" style={{ margin: 0 }}>Looking to: {p.profile.goals.map((g) => goals[g] ?? g).join(', ').toLowerCase()}</p>}
    </Link>
  );
}
