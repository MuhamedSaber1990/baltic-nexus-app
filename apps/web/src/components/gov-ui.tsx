'use client';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { useGovCan, useSession } from './providers';
import { Empty, SignedIn } from './ui';

/** Shows the children only to people whose visit manager level includes the action. */
export function GovOnly({ need, children }: { need: string; children: ReactNode }) {
  const t = useT();
  const { me } = useSession();
  const can = useGovCan();
  return (
    <SignedIn what={t('the visit manager')}>
      {!me?.gov ? <Empty>{t('This area is for the visit team and partner institution staff.')}</Empty>
        : can(need) ? children : <Empty>{t('Your level in the visit manager does not include this page.')}</Empty>}
    </SignedIn>
  );
}

/** A 0-100 completeness bar. */
export function GovBar({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="govbar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={label}>
      <span className="govbar-track"><span className="govbar-fill" style={{ width: `${v}%` }} /></span>
      <b>{v}%</b>
    </div>
  );
}

/** A small label from the sample data script. */
export function GovSample({ show }: { show: boolean }) {
  const t = useT();
  return show ? <span className="badge">{t('Sample')}</span> : null;
}
