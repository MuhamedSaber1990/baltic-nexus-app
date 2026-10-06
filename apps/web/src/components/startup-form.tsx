'use client';
import { Chips, Field } from './ui';
import { COUNTRIES, SECTORS, STAGES } from '@/lib/deals';

export interface ProfileForm { companyName: string; shortSummary: string; fullDescription: string; website: string; linkedinCompanyUrl: string; contactPhone: string; companyContactEmail: string;
  incorporationCountry: string; headquartersCountry: string; primarySector: string; sectorTags: string[] }
export interface OppForm { stage: string; fundraisingStatus: string; amountMode: string; amountMinEur: string; amountMaxEur: string; plannedUseOfFunds: string;
  tractionSummary: string; tractionMetricLabel: string; tractionMetricValue: string; tractionPeriod: string; teamSize: string }

export const emptyProfile: ProfileForm = { companyName: '', shortSummary: '', fullDescription: '', website: '', linkedinCompanyUrl: '', contactPhone: '', companyContactEmail: '', incorporationCountry: 'LT', headquartersCountry: 'LT', primarySector: 'SOFTWARE_SAAS', sectorTags: [] };
export const emptyOpp: OppForm = { stage: 'SEED', fundraisingStatus: 'CURRENTLY_FUNDRAISING', amountMode: 'EXACT', amountMinEur: '', amountMaxEur: '', plannedUseOfFunds: '', tractionSummary: '', tractionMetricLabel: '', tractionMetricValue: '', tractionPeriod: '', teamSize: '' };

const n = (v: string) => (v === '' ? null : Number(v));
const s = (v: string) => (v === '' ? null : v);
export const profilePayload = (p: ProfileForm) => ({ ...p, linkedinCompanyUrl: s(p.linkedinCompanyUrl), contactPhone: s(p.contactPhone) });
export const oppPayload = (o: OppForm) => ({ stage: o.stage, fundraisingStatus: o.fundraisingStatus, amountMode: o.fundraisingStatus === 'CURRENTLY_FUNDRAISING' ? o.amountMode : null,
  amountMinEur: n(o.amountMinEur), amountMaxEur: o.amountMode === 'RANGE' ? n(o.amountMaxEur) : n(o.amountMinEur), plannedUseOfFunds: s(o.plannedUseOfFunds),
  tractionSummary: s(o.tractionSummary), tractionMetricLabel: s(o.tractionMetricLabel), tractionMetricValue: s(o.tractionMetricValue), tractionPeriod: s(o.tractionPeriod), teamSize: n(o.teamSize) });

export function ProfileFields({ p, set }: { p: ProfileForm; set: (p: ProfileForm) => void }) {
  const f = (k: keyof ProfileForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set({ ...p, [k]: e.target.value });
  return (
    <>
      <div className="formgrid">
        <Field label="Company name (private)"><input className="field" required value={p.companyName} onChange={f('companyName')} /></Field>
        <Field label="Website (private)"><input className="field" type="url" required value={p.website} onChange={f('website')} /></Field>
        <Field label="Company contact email (private)"><input className="field" type="email" required value={p.companyContactEmail} onChange={f('companyContactEmail')} /></Field>
        <Field label="Phone (optional, private)"><input className="field" value={p.contactPhone} onChange={f('contactPhone')} /></Field>
        <Field label="LinkedIn company page (optional, private)"><input className="field" type="url" value={p.linkedinCompanyUrl} onChange={f('linkedinCompanyUrl')} /></Field>
        <Field label="Primary sector"><select className="field" value={p.primarySector} onChange={f('primarySector')}>{Object.entries(SECTORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Country of incorporation"><select className="field" value={p.incorporationCountry} onChange={f('incorporationCountry')}>{Object.entries(COUNTRIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Headquarters country"><select className="field" value={p.headquartersCountry} onChange={f('headquartersCountry')}>{Object.entries(COUNTRIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      </div>
      <Field label="Anonymous summary (shown to investors, max 280 characters)" hint="Describe what you do without your name, product name or anything that identifies you."><textarea className="field" maxLength={280} required value={p.shortSummary} onChange={f('shortSummary')} /></Field>
      <Field label="Full description (private until you share)"><textarea className="field" required value={p.fullDescription} onChange={f('fullDescription')} /></Field>
      <span className="formlabel">Extra sector tags</span><Chips options={Object.keys(SECTORS)} labels={SECTORS} value={p.sectorTags} onChange={(sectorTags) => set({ ...p, sectorTags: sectorTags.slice(0, 4) })} />
    </>
  );
}

export function OppFields({ o, set }: { o: OppForm; set: (o: OppForm) => void }) {
  const f = (k: keyof OppForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set({ ...o, [k]: e.target.value });
  const raising = o.fundraisingStatus === 'CURRENTLY_FUNDRAISING';
  return (
    <>
      <div className="formgrid">
        <Field label="Funding stage"><select className="field" value={o.stage} onChange={f('stage')}>{Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Fundraising status"><select className="field" value={o.fundraisingStatus} onChange={f('fundraisingStatus')}><option value="CURRENTLY_FUNDRAISING">Currently fundraising</option><option value="NOT_CURRENTLY_FUNDRAISING">Not currently fundraising</option></select></Field>
        {raising && <>
          <Field label="Show amount as"><select className="field" value={o.amountMode} onChange={f('amountMode')}><option value="EXACT">Exact target</option><option value="RANGE">Range</option></select></Field>
          <Field label={o.amountMode === 'RANGE' ? 'Minimum (EUR)' : 'Target (EUR)'}><input className="field" type="number" min={0} value={o.amountMinEur} onChange={f('amountMinEur')} /></Field>
          {o.amountMode === 'RANGE' && <Field label="Maximum (EUR)"><input className="field" type="number" min={0} value={o.amountMaxEur} onChange={f('amountMaxEur')} /></Field>}
          <Field label="Planned use of funds"><input className="field" value={o.plannedUseOfFunds} onChange={f('plannedUseOfFunds')} /></Field>
        </>}
        <Field label="Team size (optional)"><input className="field" type="number" min={1} value={o.teamSize} onChange={f('teamSize')} /></Field>
      </div>
      <Field label="Traction summary (optional, shown as startup-reported)"><input className="field" maxLength={280} value={o.tractionSummary} onChange={f('tractionSummary')} /></Field>
      <div className="formgrid three">
        <Field label="Metric"><input className="field" placeholder="ARR" value={o.tractionMetricLabel} onChange={f('tractionMetricLabel')} /></Field>
        <Field label="Value"><input className="field" placeholder="€220K" value={o.tractionMetricValue} onChange={f('tractionMetricValue')} /></Field>
        <Field label="Period"><input className="field" placeholder="last 12 months" value={o.tractionPeriod} onChange={f('tractionPeriod')} /></Field>
      </div>
    </>
  );
}
