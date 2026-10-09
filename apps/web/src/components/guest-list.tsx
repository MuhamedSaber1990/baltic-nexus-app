'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { ROLE_NAMES, type Person } from '@/lib/directory';
import { useToast } from './providers';
import { ConnectButton, type ConnectionState } from './connect-button';
import { Empty, Loading } from './ui';

type Guest = Person & { listed: boolean; checkedIn: boolean; bookmarked: boolean; connection: ConnectionState; match?: { score: number; reasons: string[]; opinion: { explanation: string; talking_points: string[] } | null } };
interface Guests { visible: boolean; count: number; reason?: string; people: Guest[] }
interface Taxonomy { interests: string[]; goals: { key: string; label: string }[] }

/** The event's guest lists: everyone attending, and the people this user bookmarked. Same filters for everyone. */
export function GuestList({ eventId, organizer }: { eventId: string; organizer: boolean }) {
  const toast = useToast();
  const [tab, setTab] = useState<'all' | 'matching' | 'bookmarks'>('all');
  const [f, setF] = useState({ q: '', type: '', interest: '', goal: '' });
  const qs = new URLSearchParams({ list: tab, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }).toString();
  const { data, reload } = useApi<Guests>(`/events/${eventId}/guests?${qs}`);
  const { data: tax } = useApi<Taxonomy>('/meta/taxonomy');
  const goals = Object.fromEntries((tax?.goals ?? []).map((g) => [g.key, g.label]));
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function mark(p: Guest) {
    try { await api(`/events/${eventId}/bookmarks/${p.id}`, { method: p.bookmarked ? 'DELETE' : 'POST' }); reload(); }
    catch (x) { toast((x as Error).message, 'error'); }
  }

  if (!data) return <Loading />;
  if (!data.visible) return <div className="panel"><p className="sectiontitle">Guest list</p><p className="small muted" style={{ margin: 0 }}>{data.count} attending. {data.reason}</p></div>;
  return (
    <div className="panel">
      <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>Guest list · {data.count} attending</p>
        <div className="row" role="tablist">{(['all', 'matching', 'bookmarks'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`btn small ${tab === t ? '' : 'secondary'}`} onClick={() => setTab(t)}>{t === 'all' ? 'Everyone' : t === 'matching' ? 'Matches for you' : 'Bookmarked'}</button>)}</div></div>
      <div className="toolbar" style={{ marginTop: 12 }}>
        <input id={`guests-q-${eventId}`} className="field search" placeholder="Search names or headlines" value={f.q} onChange={set('q')} aria-label="Search guests" />
        <select id={`guests-type-${eventId}`} className="field" value={f.type} onChange={set('type')} aria-label="Role"><option value="">All roles</option>{Object.entries(ROLE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select id={`guests-interest-${eventId}`} className="field" value={f.interest} onChange={set('interest')} aria-label="Interest"><option value="">All interests</option>{tax?.interests.map((i) => <option key={i}>{i}</option>)}</select>
        <select id={`guests-goal-${eventId}`} className="field" value={f.goal} onChange={set('goal')} aria-label="Goal"><option value="">Any goal</option>{tax?.goals.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select>
      </div>
      {data.people.length ? <div className="list">{data.people.map((p) => (
        <div key={p.id} className="listrow">
          <Link href={`/people/${p.id}`} style={{ color: 'inherit', textDecoration: 'none', minWidth: 0 }}>
            <b>{p.displayName}</b> <span className="small muted">· {ROLE_NAMES[p.accountType]}{p.profile?.headline ? ` · ${p.profile.headline}` : ''}{p.pageMemberships[0] ? ` · ${p.pageMemberships[0].page.name}` : ''}</span>
            {p.match ? <div className="small" style={{ marginTop: 2 }}><span className="badge ok">{Math.round(p.match.score * 100)}% match</span> <span className="muted">{p.match.reasons.join(' · ')}</span>
              {p.match.opinion && <div className="muted" style={{ marginTop: 2 }}>Second opinion: {p.match.opinion.explanation}</div>}</div>
              : !!p.profile?.goals.length && <div className="small muted">Looking to: {p.profile.goals.map((g) => goals[g] ?? g).join(', ').toLowerCase()}</div>}
          </Link>
          <span className="row">
            {organizer && !p.listed && <span className="badge">Hidden</span>}
            {p.checkedIn && <span className="badge ok">Here</span>}
            <button className="textbtn" onClick={() => mark(p)} aria-pressed={p.bookmarked}>{p.bookmarked ? '★ Saved' : '☆ Save'}</button>
            <ConnectButton userId={p.id} eventId={eventId} initial={p.connection} small />
          </span>
        </div>))}</div>
        : <Empty>{tab === 'bookmarks' ? 'Save people from the guest list to find them here.' : tab === 'matching' ? 'No strong matches yet. Add interests and goals to your profile, or check back as more people register.' : 'No one matches these filters.'}</Empty>}
    </div>
  );
}
