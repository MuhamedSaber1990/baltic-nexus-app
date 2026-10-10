'use client';
import { useT } from '@/lib/i18n';
import { TIER_NAMES } from '@/lib/directory';

/** The trust tier, optionally with the score out of 100. */
export function TrustBadge({ tier, score, showScore = true }: { tier?: string | null; score?: number | null; showScore?: boolean }) {
  const t = useT();
  const k = tier ?? 'UNRATED';
  return (
    <span className={`badge tier tier-${k.toLowerCase()}`} title={t('Trust score {n} of 100', { n: score ?? 0 })}>
      {k !== 'UNRATED' && <span aria-hidden="true">◆ </span>}{t(TIER_NAMES[k] ?? k)}{showScore && score != null ? ` · ${score}` : ''}
    </span>
  );
}
