'use client';
import { FOLLOW_UP, SHARE_LABELS, type Disclosure } from '@/lib/ideas';
import { useT } from '@/lib/i18n';
import { SectionPicker } from './idea-sections';

export const NOTHING: Disclosure = { title: true, fullDescription: false, companyName: false, website: false, contactEmail: true, contactPhone: false, linkedinUrl: false, patentNumber: false, authorProfile: false, document: false, preferredFollowUp: 'EMAIL', sections: [] };

/** Choose exactly what one requester may see: locked sections and private fields. Fields you haven't filled in can't be shared. */
export function DisclosurePicker({ value, onChange, has, documentRevoked, lockedSections = [] }: { value: Disclosure; onChange: (d: Disclosure) => void; has: Record<string, boolean>; documentRevoked?: boolean; lockedSections?: string[] }) {
  const t = useT();
  const keys = Object.keys(SHARE_LABELS) as (keyof typeof SHARE_LABELS)[];
  return (
    <div className="stack" style={{ gap: 8 }}>
      <SectionPicker kinds={lockedSections} value={value.sections ?? []} onChange={(sections) => onChange({ ...value, sections })} />
      <span className="formlabel">{t('Details to share')}</span>
      <div className="sharegrid">{keys.map((k) => {
        const missing = (k in has && !has[k]) || (k === 'document' && documentRevoked);
        return <label key={k} className="check"><input type="checkbox" disabled={missing} checked={value[k] && !missing} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} />
          <span>{t(SHARE_LABELS[k])}{missing && <span className="small muted"> ({k === 'document' && documentRevoked ? t('revoked, cannot be shared again') : t('not added')})</span>}</span></label>;
      })}</div>
      <label className="formlabel" htmlFor="followup">{t('Preferred follow-up')}</label>
      <select id="followup" className="field" value={value.preferredFollowUp} onChange={(e) => onChange({ ...value, preferredFollowUp: e.target.value })}>{Object.entries(FOLLOW_UP).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
    </div>
  );
}
