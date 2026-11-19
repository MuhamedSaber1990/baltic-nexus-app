'use client';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { site } from '@/lib/site';

export function Footer() {
  const t = useT();
  return (
    <footer className="footer">
      <span>© 2026 {site.name}</span>
      <nav aria-label={t('Legal and contact')}>
        <Link href="/help">{t('Help')}</Link>
        <Link href="/about">{t('About')}</Link>
        <Link href="/privacy">{t('Privacy')}</Link>
        <Link href="/terms">{t('Terms')}</Link>
        <a href={`mailto:${site.contactEmail}`}>{t('Contact')}</a>
      </nav>
    </footer>
  );
}
