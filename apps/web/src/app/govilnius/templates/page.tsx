'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { AGENDA_KINDS, VISIT_SECTORS, kindLabel, sectorLabel, type AgendaTemplate, type TemplateDay, type VisitSector } from '@/lib/govdata';
import { useGovCan, useToast } from '@/components/providers';
import { Empty, ErrorBox, Field, Loading, PageHead } from '@/components/ui';
import { GovOnly, GovSample } from '@/components/gov-ui';

interface Draft { id?: string; name: string; sector: VisitSector; days: TemplateDay[] }
const blankItem = () => ({ startTime: '09:00', title: '', kind: 'MEETING' as const, owner: 'Go Vilnius' });
const blank = (): Draft => ({ name: '', sector: 'FINTECH', days: [{ day: 1, items: [blankItem()] }] });

function Editor({ initial, onDone }: { initial: Draft; onDone: (saved: boolean) => void }) {
  const t = useT();
  const toast = useToast();
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const setDay = (i: number, fn: (day: TemplateDay) => TemplateDay) => setD({ ...d, days: d.days.map((x, j) => (j === i ? fn(x) : x)) });

  async function save() {
    const days = d.days.map((x, i) => ({ day: i + 1, items: x.items.filter((it) => it.title.trim()).map((it) => ({ ...it, owner: it.owner?.trim() || undefined })) })).filter((x) => x.items.length);
    if (!d.name.trim()) { toast(t('Give the template a name.'), 'error'); return; }
    if (!days.length) { toast(t('Add at least one agenda item with a title.'), 'error'); return; }
    setBusy(true);
    try {
      const json = { name: d.name, sector: d.sector, days: days.map((x, i) => ({ ...x, day: i + 1 })) };
      if (d.id) await api(`/govilnius/templates/${d.id}`, { method: 'PATCH', json });
      else await api('/govilnius/templates', { method: 'POST', json });
      toast(t('Template saved.'));
      onDone(true);
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  }

  return (
    <div className="panel">
      <p className="sectiontitle">{d.id ? t('Edit template') : t('New template')}</p>
      <div className="formgrid">
        <Field label={t('Name')}><input className="field" value={d.name} maxLength={160} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
        <Field label={t('Sector')}>
          <select className="field" value={d.sector} onChange={(e) => setD({ ...d, sector: e.target.value as VisitSector })}>
            {VISIT_SECTORS.map((s) => <option key={s} value={s}>{sectorLabel(t, s)}</option>)}
          </select>
        </Field>
      </div>
      {d.days.map((day, i) => (
        <div key={i} className="govday">
          <div className="between">
            <b>{t('Day {n}', { n: i + 1 })}</b>
            <span className="row">
              <button type="button" className="textbtn" onClick={() => setDay(i, (x) => ({ ...x, items: [...x.items, blankItem()] }))}>{t('+ Item')}</button>
              {d.days.length > 1 && <button type="button" className="textbtn danger" onClick={() => setD({ ...d, days: d.days.filter((_, j) => j !== i) })}>{t('Remove day')}</button>}
            </span>
          </div>
          {day.items.map((it, k) => {
            const setItem = (patch: Partial<typeof it>) => setDay(i, (x) => ({ ...x, items: x.items.map((y, m) => (m === k ? { ...y, ...patch } : y)) }));
            return (
              <div key={k} className="govitemrow">
                <input className="field" type="time" aria-label={t('Start time')} value={it.startTime} onChange={(e) => setItem({ startTime: e.target.value })} />
                <input className="field" aria-label={t('Activity')} placeholder={t('Activity')} value={it.title} maxLength={200} onChange={(e) => setItem({ title: e.target.value })} />
                <select className="field" aria-label={t('Kind')} value={it.kind} onChange={(e) => setItem({ kind: e.target.value as typeof it.kind })}>
                  {AGENDA_KINDS.map((k2) => <option key={k2} value={k2}>{kindLabel(t, k2)}</option>)}
                </select>
                <input className="field" aria-label={t('Responsible institution')} placeholder={t('Responsible institution')} value={it.owner ?? ''} maxLength={120} onChange={(e) => setItem({ owner: e.target.value })} />
                <button type="button" className="textbtn danger" disabled={day.items.length <= 1} aria-label={t('Remove item')}
                  onClick={() => setDay(i, (x) => ({ ...x, items: x.items.filter((_, m) => m !== k) }))}>✕</button>
              </div>
            );
          })}
        </div>
      ))}
      <div className="btnrow">
        <button type="button" className="btn small secondary" onClick={() => setD({ ...d, days: [...d.days, { day: d.days.length + 1, items: [blankItem()] }] })}>{t('+ Day')}</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn small secondary" onClick={() => onDone(false)}>{t('Cancel')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={save}>{t('Save template')}</button>
      </div>
    </div>
  );
}

function Templates() {
  const t = useT();
  const toast = useToast();
  const can = useGovCan();
  const manage = can('templates.manage');
  const { data, error, reload } = useApi<AgendaTemplate[]>('/govilnius/templates');
  const [draft, setDraft] = useState<Draft | null>(null);

  async function remove(tpl: AgendaTemplate) {
    if (!confirm(t('Delete the template "{name}"?', { name: tpl.name }))) return;
    try { await api(`/govilnius/templates/${tpl.id}`, { method: 'DELETE' }); toast(t('Template deleted.')); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }

  if (error && !data) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const sectors = VISIT_SECTORS.filter((s) => data.some((x) => x.sector === s));
  return (
    <div className="stack">
      {manage && !draft && <div><button type="button" className="btn small" onClick={() => setDraft(blank())}>{t('New template')}</button></div>}
      {draft && <Editor key={draft.id ?? 'new'} initial={draft} onDone={(saved) => { setDraft(null); if (saved) reload(); }} />}
      {!data.length && <Empty>{t('No templates yet.')}</Empty>}
      {sectors.map((s) => (
        <section key={s} className="stack">
          <p className="sectiontitle" style={{ margin: 0 }}>{sectorLabel(t, s)}</p>
          <div className="govcards">
            {data.filter((x) => x.sector === s).map((tpl) => (
              <div key={tpl.id} className="panel">
                <div className="between">
                  <span><b>{tpl.name}</b> <GovSample show={tpl.isSample} /></span>
                  {manage && <span className="row">
                    <button type="button" className="textbtn" onClick={() => setDraft({ id: tpl.id, name: tpl.name, sector: tpl.sector, days: tpl.days })}>{t('Edit')}</button>
                    <button type="button" className="textbtn danger" onClick={() => remove(tpl)}>{t('Delete')}</button>
                  </span>}
                </div>
                {tpl.days.map((day) => (
                  <div key={day.day} className="govday">
                    <span className="small muted">{t('Day {n}', { n: day.day })}</span>
                    <div className="list">
                      {day.items.map((it, i) => (
                        <div key={i} className="listrow">
                          <span><span className="mono">{it.startTime}</span> {it.title}</span>
                          <span className="tags"><span className="tag">{kindLabel(t, it.kind)}</span>{it.owner && <span className="tag place">{it.owner}</span>}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export default function Page() {
  const t = useT();
  return (
    <>
      <PageHead eyebrow={t('Go Vilnius')} title={t('Agenda templates')} sub={t('Standard visit programmes by sector. New visits start from one of these.')} />
      <GovOnly need="visits.view"><Templates /></GovOnly>
    </>
  );
}
