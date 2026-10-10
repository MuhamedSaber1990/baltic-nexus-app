'use client';
import { useState, type FormEvent } from 'react';
import { useT } from '@/lib/i18n';
import { ADMIN_CATEGORIES, ORG_CATEGORIES, REVENUE_BUCKETS, SIZE_BUCKETS, type Org } from '@/lib/directory';
import { useCan } from './providers';
import { ErrorBox, Field } from './ui';

export type OrgInput = Pick<Org, 'kind' | 'name' | 'website' | 'description' | 'industry' | 'sizeBucket' | 'revenueBucket' | 'city' | 'country'> & { companyCode?: string | null };
const EMPTY: OrgInput = { kind: 'BUSINESS', name: '', website: null, description: null, industry: null, sizeBucket: null, revenueBucket: null, city: 'Vilnius', country: 'Lithuania' };

/** Create or edit an organization's profile. Government agencies and startup hubs are offered to platform admins only. */
export function OrgForm({ initial, submitLabel, onSubmit, askCode = false }: { initial?: OrgInput; submitLabel: string; onSubmit: (p: OrgInput) => Promise<void>; askCode?: boolean }) {
  const t = useT();
  const can = useCan();
  const [p, setP] = useState<OrgInput>(initial ? { kind: initial.kind, name: initial.name, website: initial.website, description: initial.description, industry: initial.industry,
    sizeBucket: initial.sizeBucket, revenueBucket: initial.revenueBucket, city: initial.city, country: initial.country } : EMPTY);
  const [err, setErr] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const set = (k: keyof OrgInput) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value || null });
  const categories = Object.entries(ORG_CATEGORIES).filter(([k]) => can('admin') || !ADMIN_CATEGORIES.includes(k) || k === initial?.kind);
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(undefined); setBusy(true);
    try { await onSubmit(p); } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="stack">
      <div className="formgrid">
        <Field label={t('Name')}><input id="org-name" className="field" required minLength={2} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
        <Field label={t('Category')}><select id="org-kind" className="field" value={p.kind} disabled={!can('admin') && ADMIN_CATEGORIES.includes(initial?.kind ?? '')} onChange={set('kind')}>
          {categories.map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></Field>
        {askCode && <Field label={t('Company code')} hint={t('From the Register of Legal Entities. Used to check the company with the Registry Centre.')}>
          <input id="org-code" className="field" inputMode="numeric" pattern="\d{7,9}" value={p.companyCode ?? ''} onChange={(e) => setP({ ...p, companyCode: e.target.value || undefined })} /></Field>}
        <Field label={t('Website')}><input id="org-website" className="field" type="url" placeholder="https://" value={p.website ?? ''} onChange={set('website')} /></Field>
        <Field label={t('Industry')}><input id="org-industry" className="field" value={p.industry ?? ''} onChange={set('industry')} /></Field>
        <Field label={t('Employees')}><select id="org-size" className="field" value={p.sizeBucket ?? ''} onChange={set('sizeBucket')}><option value="">{t('Not shown')}</option>{SIZE_BUCKETS.map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
        <Field label={t('Yearly revenue')}><select id="org-revenue" className="field" value={p.revenueBucket ?? ''} onChange={set('revenueBucket')}><option value="">{t('Not shown')}</option>{Object.entries(REVENUE_BUCKETS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></Field>
        <Field label={t('City')}><input id="org-city" className="field" value={p.city ?? ''} onChange={set('city')} /></Field>
        <Field label={t('Country')}><input id="org-country" className="field" value={p.country ?? ''} onChange={set('country')} /></Field>
      </div>
      <Field label={t('About the organization')}><textarea id="org-description" className="field" maxLength={2000} value={p.description ?? ''} onChange={set('description')} /></Field>
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn" disabled={busy || p.name.trim().length < 2}>{submitLabel}</button></div>
    </form>
  );
}
