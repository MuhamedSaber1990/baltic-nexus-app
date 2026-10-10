'use client';
import { useT } from '@/lib/i18n';

/** A small "verified" mark: for investors checked by Baltic Nexus admins, or organizations verified by a hub or an admin. */
export function VerifiedBadge({ kind = 'investor', compact = false }: { kind?: 'investor' | 'organization'; compact?: boolean }) {
  const t = useT();
  const text = kind === 'investor' ? t('Verified investor') : t('Verified organization');
  return <span className="verified-mark" title={text} aria-label={text}>✓{!compact && <> {text}</>}</span>;
}
