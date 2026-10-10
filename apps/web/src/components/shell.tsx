'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { useCan, useSession } from './providers';
import { Footer } from './footer';

type Item = { href: string; label: string; icon: string; show?: boolean };

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { me, refresh } = useSession();
  const can = useCan();
  const ws = me?.workspaces;
  // Link views and sign-in show no workspace tabs; public information pages show tabs but no sidebar.
  const bare = path === '/login' || path.startsWith('/invite/') || path.startsWith('/feedback/t/');
  const pageOnly = bare || ['/', '/about', '/privacy', '/terms', '/account', '/onboarding', '/set-password'].includes(path);
  const needsSetup = !!me?.user && !me.user.onboarded && !['/onboarding', '/set-password', '/login'].includes(path) && !path.startsWith('/feedback/t/');

  const area = path.startsWith('/dashboard') || path.startsWith('/calendar') || path.startsWith('/feedback') ? 'home' : path.startsWith('/ideas') ? 'ideas' : path.startsWith('/admin') ? 'admin' : ['/people', '/pages', '/network', '/messages', '/notifications'].some((p) => path.startsWith(p)) ? 'network' : 'events';
  const tabs = [
    { key: 'home', href: '/dashboard', label: 'Dashboard', show: !!me?.user },
    { key: 'events', href: '/events', label: 'Events' },
    { key: 'network', href: '/network', label: 'Network', show: !!me?.user },
    { key: 'ideas', href: can('ideas.browse') ? '/ideas' : '/ideas/mine', label: 'Ideas', show: can('ideas.browse') || can('ideas.create') },
    { key: 'admin', href: '/admin/events', label: 'Admin', show: !!ws?.admin },
  ].filter((t) => t.show !== false);

  const nav: Record<string, Item[]> = {
    home: [
      { href: '/dashboard', label: 'Overview', icon: '⌂' },
      { href: '/calendar', label: 'Calendar', icon: '▦' },
      { href: '/feedback', label: 'Feedback', icon: '★' },
      { href: '/events/mine', label: 'My events', icon: '▣' },
      { href: '/network', label: 'Connections', icon: '⇄' },
    ],
    network: [
      { href: '/network', label: 'Connections', icon: '⇄' },
      { href: '/messages', label: 'Messages', icon: '✉' },
      { href: '/people', label: 'People', icon: '◉', show: can('people.search') },
      { href: '/pages', label: 'Business Pages', icon: '▤' },
      { href: '/pages/new', label: 'Create a page', icon: '＋', show: can('pages.create') },
    ],
    events: [
      { href: '/events', label: 'Browse events', icon: '⌕' },
      { href: '/events/for-you', label: 'For you', icon: '★' },
      { href: '/events/saved', label: 'Saved', icon: '♡' },
      { href: '/events/mine', label: 'My events', icon: '▣', show: !!me?.user },
      { href: '/events/new', label: 'Create an event', icon: '＋', show: can('events.create') },
      { href: '/events/submit', label: 'Submit an event', icon: '↗' },
    ],
    ideas: [
      { href: '/ideas', label: 'Idea Panel', icon: '⌕', show: can('ideas.browse') },
      { href: '/ideas/requests', label: 'My requests', icon: '↗', show: can('ideas.requestContact') },
      { href: '/ideas/mine', label: 'My ideas', icon: '▤', show: can('ideas.create') },
      { href: '/ideas/inbox', label: 'Contact requests', icon: '▣', show: can('ideas.create') },
      { href: '/ideas/new', label: 'New idea', icon: '＋', show: can('ideas.create') },
    ],
    admin: [
      { href: '/admin/approvals', label: 'Role approvals', icon: '✓' },
      { href: '/admin/reports', label: 'Reported users', icon: '⚑' },
      { href: '/admin/events', label: 'Event review', icon: '✓' },
      { href: '/admin/events/duplicates', label: 'Duplicates', icon: '⧉' },
      { href: '/admin/events/sources', label: 'Sources', icon: '⚙' },
      { href: '/admin/feedback', label: 'Feedback', icon: '★' },
      { href: '/admin/reports/investors', label: 'Investor visits', icon: '⌖' },
      { href: '/admin/mail', label: 'Email outbox', icon: '✉' },
    ],
  };
  const items = nav[area]!.filter((i) => i.show !== false);
  const active = (href: string) => path === href || (href !== '/events' && href !== '/ideas' && href !== '/admin/events' && href !== '/admin/reports' && path.startsWith(href + '/'));

  async function logout() { await api('/auth/logout', { method: 'POST' }); await refresh(); router.push('/'); }

  return (
    <>
      <header className="topbar">
        <Link href="/events" className="brand"><span className="brandmark">bn</span><span>Baltic Nexus</span></Link>
        {!bare && <nav className="tabs" aria-label="Workspace">{tabs.map((t) => <Link key={t.key} href={t.href} className={`tab ${area === t.key && !pageOnly ? 'active' : ''}`}>{t.label}</Link>)}</nav>}
        <div className="userbox">
          {me?.user ? (
            <>
              <Link className="textbtn" href="/messages" aria-label={`Messages${me.unread?.messages ? `, ${me.unread.messages} unread` : ''}`}>Messages{!!me.unread?.messages && <span className="hdr-badge">{me.unread.messages}</span>}</Link>
              <Link className="textbtn" href="/notifications" aria-label={`Notifications${me.unread?.notifications ? `, ${me.unread.notifications} new` : ''}`}>🔔{!!me.unread?.notifications && <span className="hdr-badge">{me.unread.notifications}</span>}</Link>
              <Link className="who" href="/account" style={{ color: 'inherit', textDecoration: 'none' }}>{me.user.displayName}</Link>
              <span className="avatar" title={me.user.email}>{me.user.displayName.slice(0, 1)}</span>
              <button className="textbtn" onClick={logout}>Sign out</button>
            </>
          ) : me ? <Link className="btn small" href={`/login?returnTo=${encodeURIComponent(path)}`}>Sign in</Link> : null}
        </div>
      </header>
      {needsSetup && <div className="setupbar" role="status">Finish setting up your account to get event suggestions and apply for a role. <Link href={`/onboarding?next=${encodeURIComponent(path)}`}>Continue setup →</Link></div>}
      {pageOnly ? <main className="content" style={{ margin: '0 auto' }}>{children}<Footer /></main> : (
        <div className="layout">
          <aside className="side">
            <div className="label">{area === 'ideas' ? 'Ideas' : area === 'home' ? 'Dashboard' : area[0]!.toUpperCase() + area.slice(1)}</div>
            {items.map((i) => <Link key={i.href} href={i.href} className={`navitem ${active(i.href) || path === i.href ? 'active' : ''}`}><span>{i.icon}</span>{i.label}</Link>)}
          </aside>
          <main className="content">{children}<Footer /></main>
        </div>
      )}
    </>
  );
}
