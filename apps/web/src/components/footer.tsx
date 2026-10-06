import Link from 'next/link';
import { site } from '@/lib/site';

export function Footer() {
  return (
    <footer className="footer">
      <span>© 2026 {site.name}</span>
      <nav aria-label="Legal and contact">
        <Link href="/about">About</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <a href={`mailto:${site.contactEmail}`}>Contact</a>
      </nav>
    </footer>
  );
}
