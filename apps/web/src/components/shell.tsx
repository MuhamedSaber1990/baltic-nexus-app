'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { useLocale } from '@/lib/i18n';
import { useCan, useSession } from './providers';
import { Footer } from './footer';

type Item = { href: string; label: string; icon: string; show?: boolean };

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { me, refresh } = useSession();
  const can = useCan();
  const { t, locale, setLocale } = useLocale();
  const gov = me?.gov;
  const ws = me?.workspaces;
  // Link views and sign-in show no workspace tabs; public information pages show tabs but no sidebar.
  const bare = path === '/login' || path.startsWith('/invite/') || path.startsWith('/feedback/t/') || path.startsWith('/v/');
  const pageOnly = bare || ['/', '/about', '/privacy', '/terms', '/account', '/onboarding', '/set-password'].includes(path);
  const needsSetup = !!me?.user && !me.user.onboarded && !['/onboarding', '/set-password', '/login'].includes(path) && !path.startsWith('/feedback/t/') && !path.startsWith('/v/');

  const area = path.startsWith('/dashboard') || path.startsWith('/calendar') || path.startsWith('/feedback') ? 'home'
    : path.startsWith('/ideas') ? 'ideas' : path.startsWith('/admin') ? 'admin' : path.startsWith('/govilnius') ? 'govilnius'
    : path.startsWith('/organizations') ? 'orgs'
    : ['/people', '/network', '/messages', '/notifications'].some((p) => path.startsWith(p)) ? 'network' : 'events';
  const tabs = [
    { key: 'home', href: '/dashboard', label: t('Dashboard'), show: !!me?.user },
    { key: 'events', href: '/events', label: t('Events') },
    { key: 'network', href: '/network', label: t('Network'), show: !!me?.user },
    { key: 'orgs', href: '/organizations', label: t('Organizations') },
    { key: 'ideas', href: can('ideas.browse') ? '/ideas' : '/ideas/mine', label: t('Ideas'), show: can('ideas.browse') || can('ideas.create') },
    { key: 'govilnius', href: '/govilnius', label: t('Visits'), show: !!gov },
    { key: 'admin', href: '/admin/events', label: t('Admin'), show: !!ws?.admin },
  ].filter((x) => x.show !== false);

  const govCan = (a: string) => !!gov?.capabilities.includes(a);
  const nav: Record<string, Item[]> = {
    home: [
      { href: '/dashboard', label: t('Overview'), icon: '⌂' },
      { href: '/calendar', label: t('Calendar'), icon: '▦' },
      { href: '/feedback', label: t('Feedback'), icon: '★' },
      { href: '/events/mine', label: t('My events'), icon: '▣' },
      { href: '/network', label: t('Connections'), icon: '⇄' },
    ],
    network: [
      { href: '/network', label: t('Connections'), icon: '⇄' },
      { href: '/messages', label: t('Messages'), icon: '✉' },
      { href: '/people', label: t('People'), icon: '◉', show: can('people.search') },
    ],
    orgs: [
      { href: '/organizations', label: t('Browse organizations'), icon: '⌕' },
      { href: '/organizations/mine', label: t('My organizations'), icon: '▤', show: !!me?.user },
      { href: '/organizations/new', label: t('Create an organization'), icon: '＋', show: can('pages.create') },
    ],
    events: [
      { href: '/events', label: t('Browse events'), icon: '⌕' },
      { href: '/events/for-you', label: t('For you'), icon: '★' },
      { href: '/events/saved', label: t('Saved'), icon: '♡' },
      { href: '/events/mine', label: t('My events'), icon: '▣', show: !!me?.user },
      { href: '/events/new', label: t('Add an event'), icon: '＋' },
    ],
    ideas: [
      { href: '/ideas', label: t('Idea Panel'), icon: '⌕', show: can('ideas.browse') },
      { href: '/ideas/requests', label: t('My requests'), icon: '↗', show: can('ideas.requestContact') },
      { href: '/ideas/mine', label: t('My ideas'), icon: '▤', show: can('ideas.create') },
      { href: '/ideas/inbox', label: t('Contact requests'), icon: '▣', show: can('ideas.create') },
      { href: '/ideas/new', label: t('New idea'), icon: '＋', show: can('ideas.create') },
    ],
    govilnius: [
      { href: '/govilnius', label: t('Overview'), icon: '⌂' },
      { href: '/govilnius/visits', label: t('Visits'), icon: '▦' },
      { href: '/govilnius/visits/new', label: t('New visit'), icon: '＋', show: govCan('visits.create') },
      { href: '/govilnius/templates', label: t('Agenda templates'), icon: '▤', show: govCan('templates.manage') },
      { href: '/govilnius/data-hub', label: t('Investor Data Hub'), icon: '◫', show: govCan('data.manage') },
      { href: '/govilnius/feedback', label: t('Feedback'), icon: '★', show: govCan('feedback.view') },
      { href: '/govilnius/users', label: t('Users and access'), icon: '◉', show: govCan('users.manage') },
    ],
    admin: [
      { href: '/admin/approvals', label: t('Role approvals'), icon: '✓' },
      { href: '/admin/reports', label: t('Reported users'), icon: '⚑' },
      { href: '/admin/events', label: t('Event review'), icon: '✓' },
      { href: '/admin/events/duplicates', label: t('Duplicates'), icon: '⧉' },
      { href: '/admin/events/sources', label: t('Sources'), icon: '⚙' },
      { href: '/admin/organizations', label: t('Organizations and trust'), icon: '◆' },
      { href: '/admin/feedback', label: t('Feedback'), icon: '★' },
      { href: '/admin/reports/investors', label: t('Investor visits'), icon: '⌖' },
      { href: '/admin/mail', label: t('Email outbox'), icon: '✉' },
    ],
  };
  const areaLabel: Record<string, string> = { home: t('Dashboard'), events: t('Events'), network: t('Network'), orgs: t('Organizations'), ideas: t('Ideas'), govilnius: t('Go Vilnius visits'), admin: t('Admin') };
  const items = nav[area]!.filter((i) => i.show !== false);
  const active = (href: string) => path === href || (href !== '/events' && href !== '/ideas' && href !== '/admin/events' && href !== '/admin/reports' && href !== '/govilnius' && href !== '/organizations' && path.startsWith(href + '/'));

  async function logout() { await api('/auth/logout', { method: 'POST' }); await refresh(); router.push('/'); }

  return (
    <>
      <header className="topbar">
        <Link href="/events" className="brand"><span className="brandmark">bn</span><span>Baltic Nexus</span></Link>
        {!bare && <nav className="tabs" aria-label={t('Workspace')}>{tabs.map((x) => <Link key={x.key} href={x.href} className={`tab ${area === x.key && !pageOnly ? 'active' : ''}`}>{x.label}</Link>)}</nav>}
        <div className="userbox">
          <span className="langswitch" role="group" aria-label={t('Language')}>
            {(['en', 'lt'] as const).map((l) => <button key={l} type="button" className={locale === l ? 'active' : ''} aria-pressed={locale === l} onClick={() => setLocale(l)}>{l.toUpperCase()}</button>)}
          </span>
          {me?.user ? (
            <>
              <Link className="textbtn" href="/messages" aria-label={t('Messages')}>{t('Messages')}{!!me.unread?.messages && <span className="hdr-badge">{me.unread.messages}</span>}</Link>
              <Link className="textbtn" href="/notifications" aria-label={t('Notifications')}>🔔{!!me.unread?.notifications && <span className="hdr-badge">{me.unread.notifications}</span>}</Link>
              <Link className="who" href="/account" style={{ color: 'inherit', textDecoration: 'none' }}>{me.user.displayName}</Link>
              <span className="avatar" title={me.user.email}>{me.user.displayName.slice(0, 1)}</span>
              <button className="textbtn" onClick={logout}>{t('Sign out')}</button>
            </>
          ) : me ? <Link className="btn small" href={`/login?returnTo=${encodeURIComponent(path)}`}>{t('Sign in')}</Link> : null}
        </div>
      </header>
      {needsSetup && <div className="setupbar" role="status">{t('Finish setting up your account to get event suggestions and apply for a role.')} <Link href={`/onboarding?next=${encodeURIComponent(path)}`}>{t('Continue setup →')}</Link></div>}
      {pageOnly ? <main className="content" style={{ margin: '0 auto' }}>{children}<Footer /></main> : (
        <div className="layout">
          <aside className="side">
            <div className="label">{areaLabel[area]}</div>
            {items.map((i) => <Link key={i.href} href={i.href} className={`navitem ${active(i.href) || path === i.href ? 'active' : ''}`}><span>{i.icon}</span>{i.label}</Link>)}
          </aside>
          <main className="content">{children}<Footer /></main>
        </div>
      )}
    </>
  );
}
