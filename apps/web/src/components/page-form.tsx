'use client';
import { useState, type FormEvent } from 'react';
import { PAGE_KINDS, REVENUE_BUCKETS, SIZE_BUCKETS, type Page } from '@/lib/directory';
import { ErrorBox, Field } from './ui';

export type PageInput = Pick<Page, 'kind' | 'name' | 'website' | 'description' | 'industry' | 'sizeBucket' | 'revenueBucket' | 'city' | 'country'>;
const EMPTY: PageInput = { kind: 'BUSINESS', name: '', website: null, description: null, industry: null, sizeBucket: null, revenueBucket: null, city: 'Vilnius', country: 'Lithuania' };

/** Create or edit a Business Page. */
export function PageForm({ initial, submitLabel, onSubmit }: { initial?: PageInput; submitLabel: string; onSubmit: (p: PageInput) => Promise<void> }) {
  const [p, setP] = useState<PageInput>(initial ?? EMPTY);
  const [err, setErr] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const set = (k: keyof PageInput) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value || null });
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(undefined); setBusy(true);
    try { await onSubmit(p); } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="stack">
      <div className="formgrid">
        <Field label="Name"><input id="page-name" className="field" required minLength={2} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
        <Field label="Kind"><select id="page-kind" className="field" value={p.kind} onChange={set('kind')}>{Object.entries(PAGE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Website"><input id="page-website" className="field" type="url" placeholder="https://" value={p.website ?? ''} onChange={set('website')} /></Field>
        <Field label="Industry"><input id="page-industry" className="field" value={p.industry ?? ''} onChange={set('industry')} /></Field>
        <Field label="Employees"><select id="page-size" className="field" value={p.sizeBucket ?? ''} onChange={set('sizeBucket')}><option value="">Not shown</option>{SIZE_BUCKETS.map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
        <Field label="Yearly revenue"><select id="page-revenue" className="field" value={p.revenueBucket ?? ''} onChange={set('revenueBucket')}><option value="">Not shown</option>{Object.entries(REVENUE_BUCKETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="City"><input id="page-city" className="field" value={p.city ?? ''} onChange={set('city')} /></Field>
        <Field label="Country"><input id="page-country" className="field" value={p.country ?? ''} onChange={set('country')} /></Field>
      </div>
      <Field label="About the company"><textarea id="page-description" className="field" maxLength={2000} value={p.description ?? ''} onChange={set('description')} /></Field>
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn" disabled={busy || p.name.trim().length < 2}>{submitLabel}</button></div>
    </form>
  );
}
