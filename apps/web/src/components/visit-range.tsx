'use client';
import { Field } from './ui';
import { useT } from '@/lib/i18n';

/** The date window of the Investor Visit Report. */
export function VisitRange({ value, onChange }: { value: { from: string; to: string }; onChange: (v: { from: string; to: string }) => void }) {
  const t = useT();
  return (
    <div className="toolbar">
      <Field label={t('From')}><input id="range-from" className="field" type="date" value={value.from} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} /></Field>
      <Field label={t('To')}><input id="range-to" className="field" type="date" value={value.to} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} /></Field>
    </div>
  );
}
