'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { emailTypo, SECTOR_LABEL, SECTORS, VISITOR_LABEL, VISITOR_TYPES, type VisitDetail, type VisitMeta } from '@/lib/visits';
import { useGovCan, useToast } from '@/components/providers';
import { VisitGate } from '@/components/visit-ui';
import { Empty, ErrorBox, Field, Loading, PageHead } from '@/components/ui';

type Delegate = { name: string; email: string; title: string; organization: string };
const blank: Delegate = { name: '', email: '', title: '', organization: '' };

function NewVisit() {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const { data: meta, error } = useApi<VisitMeta>('/govilnius/meta');
  const [form, setForm] = useState({ company: '', visitorType: 'COMPANY', sector: 'FINTECH', goals: '', consultant: '', consultantFirm: '', location: '', startDate: '', endDate: '',
    status: 'PLANNED', templateId: '', rfiId: '' });
  const [institutions, setInstitutions] = useState<string[]>([]);
  const [delegates, setDelegates] = useState<Delegate[]>([{ ...blank }]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((s) => ({ ...s, [k]: v }));
  function pickRfi(id: string) {
    const r = meta?.rfis.find((x) => x.id === id);
    setForm((s) => ({ ...s, rfiId: id, status: id ? 'RFI_RECEIVED' : s.status, ...(r && !s.company ? { company: r.company, sector: r.sector } : {}) }));
  }
  async function submit() {
    setBusy(true);
    try {
      const v = await api<VisitDetail>('/govilnius/visits', { method: 'POST', json: {
        ...form, goals: form.goals || null, consultant: form.consultant || null, consultantFirm: form.consultantFirm || null, location: form.location || null,
        templateId: form.templateId || null, rfiId: form.rfiId || null, institutionIds: institutions,
        delegates: delegates.filter((d) => d.name.trim()).map((d) => ({ ...d, email: d.email.trim() || null, title: d.title || null, organization: d.organization || null })),
      } });
      toast(t('Visit {ref} created', { ref: v.refNo }));
      router.push(`/govilnius/visits?visit=${v.id}`);
    } catch (e) { toast((e as Error).message, 'error'); setBusy(false); }
  }
  if (error) return <ErrorBox error={error} />;
  if (!meta) return <Loading />;
  const others = meta.institutions.filter((i) => i.id !== meta.host.id);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="panel">
        <h2 className="sectiontitle">{t('Visitor')}</h2>
        <div className="formgrid">
          <Field label={t('Company')}><input className="field" required maxLength={160} value={form.company} onChange={(e) => set('company', e.target.value)} /></Field>
          <Field label={t('Visitor type')}><select className="field" value={form.visitorType} onChange={(e) => set('visitorType', e.target.value)}>{VISITOR_TYPES.map((x) => <option key={x} value={x}>{t(VISITOR_LABEL[x]!)}</option>)}</select></Field>
          <Field label={t('Sector')}><select className="field" value={form.sector} onChange={(e) => set('sector', e.target.value)}>{SECTORS.map((x) => <option key={x} value={x}>{t(SECTOR_LABEL[x]!)}</option>)}</select></Field>
          <Field label={t('Linked RFI')}><select className="field" value={form.rfiId} onChange={(e) => pickRfi(e.target.value)}><option value="">—</option>{meta.rfis.map((r) => <option key={r.id} value={r.id}>{r.refNo} · {r.company}</option>)}</select></Field>
          <Field label={t('Consultant')}><input className="field" maxLength={120} value={form.consultant} onChange={(e) => set('consultant', e.target.value)} /></Field>
          <Field label={t('Consultancy')}><input className="field" maxLength={160} value={form.consultantFirm} onChange={(e) => set('consultantFirm', e.target.value)} /></Field>
        </div>
        <Field label={t('Goals of the visit')}><textarea className="field" maxLength={4000} value={form.goals} onChange={(e) => set('goals', e.target.value)} /></Field>
      </div>
      <div className="panel">
        <h2 className="sectiontitle">{t('Dates and place')}</h2>
        <div className="formgrid three">
          <Field label={t('From')}><input className="field" type="date" required value={form.startDate} onChange={(e) => setForm((s) => ({ ...s, startDate: e.target.value, endDate: s.endDate && s.endDate >= e.target.value ? s.endDate : e.target.value }))} /></Field>
          <Field label={t('To')}><input className="field" type="date" required min={form.startDate} value={form.endDate} onChange={(e) => set('endDate', e.target.value)} /></Field>
          <Field label={t('Status')}><select className="field" value={form.status} onChange={(e) => set('status', e.target.value)}><option value="RFI_RECEIVED">{t('RFI received')}</option><option value="PLANNED">{t('Planned')}</option></select></Field>
        </div>
        <Field label={t('Place')}><input className="field" maxLength={200} value={form.location} onChange={(e) => set('location', e.target.value)} /></Field>
        <Field label={t('Agenda template')} hint={t('Template days become agenda items on consecutive dates from the first day.')}>
          <select className="field" value={form.templateId} onChange={(e) => set('templateId', e.target.value)}>
            <option value="">{t('Start with an empty agenda')}</option>
            {meta.templates.map((x) => <option key={x.id} value={x.id}>{x.name} · {t(SECTOR_LABEL[x.sector] ?? x.sector)} · {t('{n} days', { n: x.days })}</option>)}
          </select>
        </Field>
      </div>
      <div className="panel">
        <h2 className="sectiontitle">{t('Institutions')}</h2>
        <p className="small muted">{meta.host.id ? t('{host} takes part in every visit.', { host: meta.host.name }) : t('The host organization is not set up yet; add it as a public agency whose address matches the HOST_ORG_SLUG setting (visit-host by default).')}</p>
        {others.length === 0 ? <p className="small muted">{t('No other institutions yet.')}</p> : (
          <div className="sharegrid">
            {others.map((i) => (
              <label key={i.id} className="check"><input type="checkbox" checked={institutions.includes(i.id)} onChange={(e) => setInstitutions((s) => e.target.checked ? [...s, i.id] : s.filter((x) => x !== i.id))} /><span>{i.name}</span></label>
            ))}
          </div>
        )}
      </div>
      <div className="panel">
        <h2 className="sectiontitle">{t('Delegation')}</h2>
        {delegates.map((d, i) => (
          <div key={i} className="formgrid visit-delegate">
            <Field label={t('Name')}><input className="field" maxLength={120} value={d.name} onChange={(e) => setDelegates((s) => s.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></Field>
            <Field label={t('Email')} hint={emailTypo(d.email) ? t('Did you mean {email}?', { email: emailTypo(d.email)! }) : undefined}><input className="field" type="email" maxLength={200} value={d.email} onChange={(e) => setDelegates((s) => s.map((x, j) => j === i ? { ...x, email: e.target.value } : x))} /></Field>
            <Field label={t('Title')}><input className="field" maxLength={120} value={d.title} onChange={(e) => setDelegates((s) => s.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} /></Field>
            <Field label={t('Organization')}><input className="field" maxLength={160} value={d.organization} onChange={(e) => setDelegates((s) => s.map((x, j) => j === i ? { ...x, organization: e.target.value } : x))} /></Field>
            {delegates.length > 1 && <button type="button" className="textbtn danger" onClick={() => setDelegates((s) => s.filter((_, j) => j !== i))}>{t('Remove')}</button>}
          </div>
        ))}
        <button type="button" className="btn small secondary" onClick={() => setDelegates((s) => [...s, { ...blank }])}>+ {t('Add delegate')}</button>
        <p className="small muted">{t('The first delegate is the main contact. Delegates whose email matches a Baltic Nexus account see the agenda when they sign in.')}</p>
      </div>
      <div className="btnrow"><button className="btn" disabled={busy}>{t('Create visit')}</button></div>
    </form>
  );
}

/** Create a visit, blank or from an agenda template. */
export default function Page() {
  const t = useT();
  const govCan = useGovCan();
  return (
    <VisitGate>
      <PageHead eyebrow={t('Visit team')} title={t('New visit')} />
      {govCan('visits.create') ? <NewVisit /> : <Empty>{t('Your level in the visit manager does not include creating visits.')}</Empty>}
    </VisitGate>
  );
}
