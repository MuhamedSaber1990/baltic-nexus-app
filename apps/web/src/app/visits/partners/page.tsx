'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { Empty, ErrorBox, Field, PageHead, SignedIn } from '@/components/ui';
import { useToast } from '@/components/providers';
import { label } from '@/lib/format';

interface Partner { id: string; name: string; type: string; website: string | null; contacts: { id: string; name: string; role: string | null; email: string; phone: string | null }[]; _count: { agendaItems: number } }
const TYPES = ['UNIVERSITY', 'AGENCY', 'VC', 'ACCELERATOR', 'CORPORATE', 'STARTUP', 'PUBLIC_SECTOR', 'OTHER'];

function Directory() {
  const { data, reload, error } = useApi<Partner[]>('/partners');
  const toast = useToast();
  const [p, setP] = useState({ name: '', type: 'UNIVERSITY', website: '' });
  const [c, setC] = useState<Record<string, { name: string; role: string; email: string }>>({});
  const [err, setErr] = useState<Error>();
  async function add(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined);
    try { await api('/partners', { method: 'POST', json: { name: p.name, type: p.type, website: p.website || undefined } }); setP({ ...p, name: '', website: '' }); reload(); } catch (x) { setErr(x as Error); }
  }
  async function addContact(id: string) {
    const x = c[id]; if (!x) return;
    try { await api(`/partners/${id}/contacts`, { method: 'POST', json: { name: x.name, role: x.role || undefined, email: x.email } }); setC({ ...c, [id]: { name: '', role: '', email: '' } }); toast('Contact added.'); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  if (error) return <Empty>{error.message}</Empty>;
  return (
    <div className="stack">
      {data?.map((x) => (
        <div key={x.id} className="panel" style={{ margin: 0 }}>
          <div className="between"><div><b>{x.name}</b> <span className="badge">{label(x.type)}</span></div><span className="small muted">{x._count.agendaItems} agenda items</span></div>
          <div className="list" style={{ marginTop: 8 }}>{x.contacts.map((k) => <div key={k.id} className="listrow small"><span>{k.name}{k.role ? ` · ${k.role}` : ''}</span><span className="muted">{k.email}</span></div>)}</div>
          <div className="row" style={{ marginTop: 8 }}>
            {(['name', 'role', 'email'] as const).map((f) => <input key={f} className="field" style={{ flex: 1, minWidth: 120 }} placeholder={label(f)} value={c[x.id]?.[f] ?? ''} onChange={(e) => setC({ ...c, [x.id]: { ...(c[x.id] ?? { name: '', role: '', email: '' }), [f]: e.target.value } })} />)}
            <button className="btn small secondary" onClick={() => addContact(x.id)}>Add contact</button>
          </div>
        </div>
      ))}
      <form className="panel" onSubmit={add}>
        <p className="sectiontitle">Add a partner organization</p>
        <div className="formgrid">
          <Field label="Name"><input className="field" required value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
          <Field label="Type"><select className="field" value={p.type} onChange={(e) => setP({ ...p, type: e.target.value })}>{TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}</select></Field>
          <Field label="Website (optional)"><input className="field" type="url" value={p.website} onChange={(e) => setP({ ...p, website: e.target.value })} /></Field>
        </div>
        <ErrorBox error={err} /><div className="btnrow"><button className="btn">Add partner</button></div>
      </form>
    </div>
  );
}
export default function Page() { return <><PageHead eyebrow="Visit management" title="Partner directory" sub="Business contacts supplied by partners or your team. Never imported from registers or LinkedIn." /><SignedIn what="the partner directory"><Directory /></SignedIn></>; }
