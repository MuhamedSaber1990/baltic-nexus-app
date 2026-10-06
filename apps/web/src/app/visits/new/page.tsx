'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { Chips, ErrorBox, Field, PageHead, SignedIn } from '@/components/ui';
import { SECTORS, STAGES } from '@/lib/visits';

const MEETINGS = ['Startups', 'Investors', 'Universities', 'Public sector', 'Site visits', 'Corporates'];

function Intake() {
  const router = useRouter();
  const [f, setF] = useState({ name: '', organization: '', role: '', email: '', phone: '', country: '', publicProfileUrl: '', guestType: 'INVESTOR', startDate: '', endDate: '', purpose: '',
    interestSectors: [] as string[], interestStages: [] as string[], requestedMeetingTypes: [] as string[] });
  const [err, setErr] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined); setBusy(true);
    try {
      const v = await api<{ id: string }>('/visits', { method: 'POST', json: { guestType: f.guestType, startDate: f.startDate, endDate: f.endDate, purpose: f.purpose || undefined,
        interestSectors: f.interestSectors, interestStages: f.interestStages, requestedMeetingTypes: f.requestedMeetingTypes,
        guest: { name: f.name, organization: f.organization, role: f.role || undefined, email: f.email, phone: f.phone || undefined, country: f.country || undefined, publicProfileUrl: f.publicProfileUrl || undefined } } });
      router.push(`/visits/${v.id}`);
    } catch (x) { setErr(x as Error); setBusy(false); }
  }
  return (
    <form className="panel" style={{ maxWidth: 820 }} onSubmit={submit}>
      <p className="notice">Collect only the business details the visit needs. No passport, health or travel booking data. Let the guest know their details are kept in Baltic Nexus for planning (see the <a href="/privacy">privacy notice</a>); visit records are anonymized 24 months after the visit closes.</p>
      <div className="formgrid">
        <Field label="Guest name"><input className="field" required value={f.name} onChange={set('name')} /></Field>
        <Field label="Organization"><input className="field" required value={f.organization} onChange={set('organization')} /></Field>
        <Field label="Role"><input className="field" value={f.role} onChange={set('role')} /></Field>
        <Field label="Business email"><input className="field" type="email" required value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone (optional, coordinators only)"><input className="field" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Country"><input className="field" value={f.country} onChange={set('country')} /></Field>
        <Field label="Guest type"><select className="field" value={f.guestType} onChange={set('guestType')}><option value="INVESTOR">Investor</option><option value="CONSULTANT">Business consultant</option><option value="DELEGATION">Delegation</option><option value="OTHER">Other</option></select></Field>
        <Field label="Public profile link (optional)"><input className="field" type="url" value={f.publicProfileUrl} onChange={set('publicProfileUrl')} /></Field>
        <Field label="Arrival"><input className="field" type="date" required value={f.startDate} onChange={set('startDate')} /></Field>
        <Field label="Departure"><input className="field" type="date" required value={f.endDate} onChange={set('endDate')} /></Field>
      </div>
      <Field label="Purpose of the visit"><textarea className="field" value={f.purpose} onChange={set('purpose')} /></Field>
      <span className="formlabel">Sector interests</span><Chips options={Object.keys(SECTORS)} labels={SECTORS} value={f.interestSectors} onChange={(interestSectors) => setF({ ...f, interestSectors })} />
      <span className="formlabel">Stage interests</span><Chips options={Object.keys(STAGES)} labels={STAGES} value={f.interestStages} onChange={(interestStages) => setF({ ...f, interestStages })} />
      <span className="formlabel">Requested meetings</span><Chips options={MEETINGS} value={f.requestedMeetingTypes} onChange={(requestedMeetingTypes) => setF({ ...f, requestedMeetingTypes })} />
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn" disabled={busy}>Create visit and build programme</button></div>
    </form>
  );
}
export default function Page() { return <><PageHead eyebrow="Visit management" title="New visit" sub="Step 1 · Guest intake" /><SignedIn what="visit intake"><Intake /></SignedIn></>; }
