'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import { PAGE_KINDS, ROLE_NAMES, type Person } from '@/lib/directory';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';
import { PersonActions } from '@/components/person-actions';
import { VerifiedBadge } from '@/components/verified-badge';

interface Taxonomy { goals: { key: string; label: string }[] }

function Profile() {
  const { id } = useParams<{ id: string }>();
  const { data: p, error } = useApi<Person>(`/people/${id}`);
  const { data: tax } = useApi<Taxonomy>('/meta/taxonomy');
  if (error) return <Empty>{error.message}</Empty>;
  if (!p) return <Loading />;
  const goals = Object.fromEntries((tax?.goals ?? []).map((g) => [g.key, g.label]));
  return (
    <>
      <PageHead eyebrow={ROLE_NAMES[p.accountType] ?? 'Member'} title={p.displayName} sub={[p.profile?.headline, p.profile?.city, p.profile?.country].filter(Boolean).join(' · ')}
        actions={p.verifiedInvestor || p.verifiedInvestorAt ? <VerifiedBadge /> : undefined} />
      <div className="grid2">
        <div className="stack">
          {p.profile?.bio && <div className="panel"><p className="sectiontitle">About</p><p style={{ whiteSpace: 'pre-line', margin: 0 }}>{p.profile.bio}</p></div>}
          <div className="panel">
            <p className="sectiontitle">Looking to</p>
            {p.profile?.goals.length ? <div className="chips">{p.profile.goals.map((g) => <span key={g} className="chip on">{goals[g] ?? g}</span>)}</div> : <p className="small muted">No goals listed.</p>}
            <p className="sectiontitle" style={{ marginTop: 16 }}>Interests</p>
            {p.profile?.interests.length ? <div className="chips">{p.profile.interests.map((i) => <span key={i} className="chip">{i}</span>)}</div> : <p className="small muted">No interests listed.</p>}
          </div>
        </div>
        <div className="stack">
          <div className="panel">
            <p className="sectiontitle">Organizations</p>
            {p.pageMemberships.length ? <div className="list">{p.pageMemberships.map((m) => (
              <Link key={m.page.slug} href={`/organizations/${m.page.slug}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}><span>{m.page.name}<span className="small muted"> · {PAGE_KINDS[m.page.kind]}</span></span><span className="small muted">{m.title ?? (m.role === 'ADMIN' ? 'Admin' : '')}</span></Link>
            ))}</div> : <p className="small muted">Not linked to an organization.</p>}
          </div>
          {p.profile?.linkedinUrl && <div className="panel"><a href={p.profile.linkedinUrl} target="_blank" rel="noopener noreferrer">LinkedIn profile ↗</a></div>}
          <PersonActions userId={p.id} />
        </div>
      </div>
    </>
  );
}

export default function Page() { return <SignedIn what="this profile"><Profile /></SignedIn>; }
