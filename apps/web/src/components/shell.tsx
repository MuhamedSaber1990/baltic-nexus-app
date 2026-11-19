'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { useLocale } from '@/lib/i18n';
import { useCan, useSession } from './providers';
import { Footer } from './footer';
import { Icon, type IconName } from './icon';
import { ThemeSwitch } from './theme-switch';
import { Assistant } from './assistant';

type Item = { href: string; label: string; icon: IconName; show?: boolean };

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
  const pageOnly = bare || ['/', '/about', '/help', '/privacy', '/terms', '/account', '/onboarding', '/set-password'].includes(path);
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
      { href: '/dashboard', label: t('Overview'), icon: 'home' },
      { href: '/calendar', label: t('Calendar'), icon: 'calendar' },
      { href: '/feedback', label: t('Feedback'), icon: 'star' },
      { href: '/events/mine', label: t('My events'), icon: 'ticket' },
      { href: '/network', label: t('Connections'), icon: 'users' },
    ],
    network: [
      { href: '/network', label: t('Connections'), icon: 'users' },
      { href: '/messages', label: t('Messages'), icon: 'chat' },
      { href: '/people', label: t('People'), icon: 'search', show: can('people.search') },
    ],
    orgs: [
      { href: '/organizations', label: t('Browse organizations'), icon: 'search' },
      { href: '/organizations/mine', label: t('My organizations'), icon: 'building', show: !!me?.user },
      { href: '/organizations/new', label: t('Create an organization'), icon: 'plus', show: can('pages.create') },
    ],
    events: [
      { href: '/events', label: t('Browse events'), icon: 'search' },
      { href: '/events/for-you', label: t('For you'), icon: 'star' },
      { href: '/events/saved', label: t('Saved'), icon: 'heart' },
      { href: '/events/mine', label: t('My events'), icon: 'ticket', show: !!me?.user },
      { href: '/events/new', label: t('Add an event'), icon: 'plus' },
    ],
    ideas: [
      { href: '/ideas', label: t('Idea Panel'), icon: 'search', show: can('ideas.browse') },
      { href: '/ideas/requests', label: t('My requests'), icon: 'arrow', show: can('ideas.requestContact') },
      { href: '/ideas/mine', label: t('My ideas'), icon: 'bulb', show: can('ideas.create') },
      { href: '/ideas/inbox', label: t('Contact requests'), icon: 'inbox', show: can('ideas.create') },
      { href: '/ideas/new', label: t('New idea'), icon: 'plus', show: can('ideas.create') },
    ],
    govilnius: [
      { href: '/govilnius', label: t('Overview'), icon: 'home' },
      { href: '/govilnius/visits', label: t('Visits'), icon: 'calendar' },
      { href: '/govilnius/visits/new', label: t('New visit'), icon: 'plus', show: govCan('visits.create') },
      { href: '/govilnius/templates', label: t('Agenda templates'), icon: 'layers', show: govCan('templates.manage') },
      { href: '/govilnius/data-hub', label: t('Investor Data Hub'), icon: 'chart', show: govCan('data.manage') },
      { href: '/govilnius/feedback', label: t('Feedback'), icon: 'star', show: govCan('feedback.view') },
      { href: '/govilnius/users', label: t('Users and access'), icon: 'shield', show: govCan('users.manage') },
    ],
    admin: [
      { href: '/admin/approvals', label: t('Role approvals'), icon: 'check' },
      { href: '/admin/reports', label: t('Reported users'), icon: 'flag' },
      { href: '/admin/events', label: t('Event review'), icon: 'check' },
      { href: '/admin/events/duplicates', label: t('Duplicates'), icon: 'layers' },
      { href: '/admin/events/sources', label: t('Sources'), icon: 'settings' },
      { href: '/admin/organizations', label: t('Organizations and trust'), icon: 'shield' },
      { href: '/admin/feedback', label: t('Feedback'), icon: 'star' },
      { href: '/admin/reports/investors', label: t('Investor visits'), icon: 'map' },
      { href: '/admin/mail', label: t('Email outbox'), icon: 'mail' },
      { href: '/admin/support', label: t('Support tickets'), icon: 'inbox' },
      { href: '/admin/assistant', label: t('Assistant'), icon: 'chart' },
    ],
  };
  const areaLabel: Record<string, string> = { home: t('Dashboard'), events: t('Events'), network: t('Network'), orgs: t('Organizations'), ideas: t('Ideas'), govilnius: t('Visit manager'), admin: t('Admin') };
  const items = nav[area]!.filter((i) => i.show !== false);
  const active = (href: string) => path === href || (href !== '/events' && href !== '/ideas' && href !== '/admin/events' && href !== '/admin/reports' && href !== '/govilnius' && href !== '/organizations' && path.startsWith(href + '/'));

  async function logout() { await api('/auth/logout', { method: 'POST' }); await refresh(); router.push('/'); }

  return (
    <>
      <a className="skiplink" href="#main">{t('Skip to content')}</a>
      <header className="topbar">
        <Link href={me?.user ? '/dashboard' : '/'} className="brand"><span className="brandmark">bn</span><span className="brandname">Baltic Nexus</span></Link>
        {!bare && <nav className="tabs" aria-label={t('Workspace')}>{tabs.map((x) => <Link key={x.key} href={x.href} className={`tab ${area === x.key && !pageOnly ? 'active' : ''}`}>{x.label}</Link>)}</nav>}
        <div className="userbox">
          <ThemeSwitch />
          <span className="langswitch" role="group" aria-label={t('Language')}>
            {(['en', 'lt'] as const).map((l) => <button key={l} type="button" className={locale === l ? 'active' : ''} aria-pressed={locale === l} onClick={() => setLocale(l)}>{l.toUpperCase()}</button>)}
          </span>
          {me?.user ? (
            <>
              <Link className="iconbtn" href="/messages" aria-label={t('Messages')} title={t('Messages')}><Icon name="chat" />{!!me.unread?.messages && <span className="hdr-badge">{me.unread.messages}</span>}</Link>
              <Link className="iconbtn" href="/notifications" aria-label={t('Notifications')} title={t('Notifications')}><Icon name="bell" />{!!me.unread?.notifications && <span className="hdr-badge">{me.unread.notifications}</span>}</Link>
              <details className="usermenu">
                <summary aria-label={t('Account menu')}><span className="avatar">{me.user.displayName.slice(0, 1).toUpperCase()}</span></summary>
                <div className="usermenu-pop" role="menu" onClick={(e) => { const d = e.currentTarget.closest('details'); if (d) d.open = false; }}>
                  <div className="usermenu-who"><b>{me.user.displayName}</b><span>{me.user.email}</span></div>
                  <Link role="menuitem" href="/account"><Icon name="user" size={16} />{t('Account and profile')}</Link>
                  <Link role="menuitem" href="/calendar"><Icon name="calendar" size={16} />{t('Calendar')}</Link>
                  <button role="menuitem" type="button" onClick={logout}><Icon name="logout" size={16} />{t('Sign out')}</button>
                </div>
              </details>
            </>
          ) : me ? <Link className="btn small" href={`/login?returnTo=${encodeURIComponent(path)}`}>{t('Sign in')}</Link> : null}
        </div>
      </header>
      {needsSetup && <div className="setupbar" role="status">{t('Finish setting up your account to get event suggestions and apply for a role.')} <Link href={`/onboarding?next=${encodeURIComponent(path)}`}>{t('Continue setup →')}</Link></div>}
      {pageOnly ? <main id="main" tabIndex={-1} className="content" style={{ margin: '0 auto' }}>{children}<Footer /></main> : (
        <div className="layout">
          <aside className="side">
            <div className="label">{areaLabel[area]}</div>
            {items.map((i) => <Link key={i.href} href={i.href} className={`navitem ${active(i.href) || path === i.href ? 'active' : ''}`}><Icon name={i.icon} size={17} />{i.label}</Link>)}
          </aside>
          <main id="main" tabIndex={-1} className="content">{children}<Footer /></main>
        </div>
      )}
      {/* The visitor agenda and check-in scanner are full-screen tools; everywhere else people can ask for help. */}
      {!path.startsWith('/v/') && !path.endsWith('/checkin') && <Assistant />}
    </>
  );
}
