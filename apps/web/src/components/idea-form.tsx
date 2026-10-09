'use client';
import { useState, type FormEvent } from 'react';
import { COUNTRIES, KINDS, PATENT_STATUS, SECTORS, STAGES } from '@/lib/ideas';
import { useSession } from './providers';
import { Chips, ErrorBox, Field } from './ui';

export interface IdeaInput {
  kind: string; summary: string; sector: string; sectorTags: string[]; country: string; stage: string | null; raising: boolean; amountMinEur: number | null; amountMaxEur: number | null;
  useOfFunds: string | null; tractionSummary: string | null; teamSize: number | null; patentStatus: string | null;
  title: string; fullDescription: string; companyName: string | null; website: string | null; contactEmail: string; contactPhone: string | null; linkedinUrl: string | null; patentNumber: string | null; pageId?: string | null;
}

/** Create or edit an idea. The first part is public (anonymous); the second is shared only with people you accept. */
export function IdeaForm({ initial, submitLabel, onSubmit, editing }: { initial?: Partial<IdeaInput>; submitLabel: string; onSubmit: (v: IdeaInput) => Promise<void>; editing?: boolean }) {
  const { me } = useSession();
  const [v, setV] = useState<IdeaInput>({ kind: me?.user?.accountType === 'ENTREPRENEUR' ? 'CONCEPT' : 'PITCH', summary: '', sector: 'SOFTWARE_SAAS', sectorTags: [], country: 'LT', stage: null, raising: false,
    amountMinEur: null, amountMaxEur: null, useOfFunds: null, tractionSummary: null, teamSize: null, patentStatus: null, title: '', fullDescription: '', companyName: null, website: null,
    contactEmail: me?.user?.email ?? '', contactPhone: null, linkedinUrl: null, patentNumber: null, pageId: null, ...initial });
  const [err, setErr] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const set = (k: keyof IdeaInput) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value || null });
  const num = (k: keyof IdeaInput) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value ? Number(e.target.value) : null });
  async function submit(e: FormEvent) { e.preventDefault(); setErr(undefined); setBusy(true); try { await onSubmit(v); } catch (x) { setErr(x as Error); } finally { setBusy(false); } }

  return (
    <form onSubmit={submit} className="stack">
      <p className="sectiontitle" style={{ marginBottom: 0 }}>Public, anonymous</p>
      <p className="small muted" style={{ margin: 0 }}>Investors and Businesses see this part. Don’t mention your company name, website or patent number here; we check before publishing.</p>
      <div className="formgrid">
        <Field label="Kind"><select id="idea-kind" className="field" value={v.kind} onChange={set('kind')}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Country"><select id="idea-country" className="field" value={v.country} onChange={set('country')}>{Object.entries(COUNTRIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Main sector"><select id="idea-sector" className="field" value={v.sector} onChange={set('sector')}>{Object.entries(SECTORS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Stage"><select id="idea-stage" className="field" value={v.stage ?? ''} onChange={set('stage')}><option value="">Not stated</option>{Object.entries(STAGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      </div>
      <Field label="One-paragraph summary (20–280 characters)"><textarea id="idea-summary" className="field" required minLength={20} maxLength={280} value={v.summary} onChange={(e) => setV({ ...v, summary: e.target.value })} /></Field>
      <div><span className="formlabel">Other sectors (up to 4)</span><Chips options={Object.keys(SECTORS).filter((s) => s !== v.sector)} labels={SECTORS} value={v.sectorTags} onChange={(t) => setV({ ...v, sectorTags: t.slice(0, 4) })} /></div>
      <div className="formgrid">
        <Field label="Traction (optional)"><input id="idea-traction" className="field" maxLength={500} value={v.tractionSummary ?? ''} onChange={set('tractionSummary')} placeholder="Pilots, revenue, users" /></Field>
        <Field label="Team size"><input id="idea-team" className="field" type="number" min={1} value={v.teamSize ?? ''} onChange={num('teamSize')} /></Field>
        {v.kind === 'PATENT' && <Field label="Patent status"><select id="idea-patent-status" className="field" value={v.patentStatus ?? ''} onChange={set('patentStatus')}><option value="">Not stated</option>{Object.entries(PATENT_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>}
      </div>
      <label className="check"><input type="checkbox" checked={v.raising} onChange={(e) => setV({ ...v, raising: e.target.checked })} /><span>Raising money now</span></label>
      {v.raising && <div className="formgrid three">
        <Field label="From (EUR)"><input id="idea-min" className="field" type="number" min={0} value={v.amountMinEur ?? ''} onChange={num('amountMinEur')} /></Field>
        <Field label="To (EUR)"><input id="idea-max" className="field" type="number" min={0} value={v.amountMaxEur ?? ''} onChange={num('amountMaxEur')} /></Field>
        <Field label="Use of funds"><input id="idea-use" className="field" maxLength={500} value={v.useOfFunds ?? ''} onChange={set('useOfFunds')} /></Field>
      </div>}

      <p className="sectiontitle" style={{ marginBottom: 0, marginTop: 10 }}>Private</p>
      <p className="small muted" style={{ margin: 0 }}>Shared only with people whose contact request you accept, and only the fields you choose for each of them.</p>
      <div className="formgrid">
        <Field label="Title"><input id="idea-title" className="field" required minLength={3} maxLength={160} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Company name (optional)"><input id="idea-company" className="field" value={v.companyName ?? ''} onChange={set('companyName')} /></Field>
        <Field label="Website (optional)"><input id="idea-website" className="field" type="url" value={v.website ?? ''} onChange={set('website')} placeholder="https://" /></Field>
        <Field label="Contact email"><input id="idea-email" className="field" type="email" required value={v.contactEmail} onChange={(e) => setV({ ...v, contactEmail: e.target.value })} /></Field>
        <Field label="Phone (optional)"><input id="idea-phone" className="field" value={v.contactPhone ?? ''} onChange={set('contactPhone')} /></Field>
        <Field label="LinkedIn (optional)"><input id="idea-linkedin" className="field" type="url" value={v.linkedinUrl ?? ''} onChange={set('linkedinUrl')} /></Field>
        {v.kind === 'PATENT' && <Field label="Patent number (optional)"><input id="idea-patent" className="field" value={v.patentNumber ?? ''} onChange={set('patentNumber')} /></Field>}
        {!editing && !!me?.pages?.length && <Field label="Link to your page (optional)"><select id="idea-page" className="field" value={v.pageId ?? ''} onChange={set('pageId')}><option value="">None</option>{me.pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
      </div>
      <Field label="Full description"><textarea id="idea-description" className="field" required minLength={20} maxLength={5000} style={{ minHeight: 140 }} value={v.fullDescription} onChange={(e) => setV({ ...v, fullDescription: e.target.value })} /></Field>
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn" disabled={busy}>{submitLabel}</button></div>
    </form>
  );
}
