'use client';
import { Field } from './ui';

/** The date window of the Investor Visit Report. */
export function VisitRange({ value, onChange }: { value: { from: string; to: string }; onChange: (v: { from: string; to: string }) => void }) {
  return (
    <div className="toolbar">
      <Field label="From"><input id="range-from" className="field" type="date" value={value.from} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} /></Field>
      <Field label="To"><input id="range-to" className="field" type="date" value={value.to} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} /></Field>
    </div>
  );
}
