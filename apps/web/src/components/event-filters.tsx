'use client';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';

export interface EventFilterState { q: string; city: string[]; topic: string[]; audience: string[]; format: string[]; price: string[]; lang: string[]; from: string; to: string }
export const NO_FILTERS: EventFilterState = { q: '', city: [], topic: [], audience: [], format: [], price: [], lang: [], from: '', to: '' };

/** Query string for GET /api/events: repeated parameters for several values. */
export function filterQuery(f: EventFilterState) {
  const p = new URLSearchParams();
  if (f.q.trim()) p.append('q', f.q.trim());
  for (const k of ['city', 'topic', 'audience', 'format', 'price', 'lang'] as const) for (const v of f[k]) p.append(k, v);
  if (f.from) p.append('from', f.from);
  if (f.to) p.append('to', f.to);
  return p.toString();
}
export const activeCount = (f: EventFilterState) => f.city.length + f.topic.length + f.audience.length + f.format.length + f.price.length + f.lang.length + (f.from || f.to ? 1 : 0);

const FORMATS: [string, string][] = [['IN_PERSON', 'In person'], ['ONLINE', 'Online'], ['HYBRID', 'Hybrid']];
const PRICES: [string, string][] = [['FREE', 'Free'], ['PAID', 'Paid']];
const LANGS: [string, string][] = [['en', 'English'], ['lt', 'Lithuanian'], ['lv', 'Latvian'], ['et', 'Estonian']];

function Group({ title, options, value, onChange }: { title: string; options: [string, string][]; value: string[]; onChange: (v: string[]) => void }) {
  const t = useT();
  return (
    <fieldset className="filtergroup">
      <legend>{t(title)}</legend>
      {options.map(([v, l]) => (
        <label key={v} className="filtercheck"><input type="checkbox" checked={value.includes(v)} onChange={(e) => onChange(e.target.checked ? [...value, v] : value.filter((x) => x !== v))} /><span>{t(l)}</span></label>))}
    </fieldset>
  );
}

/** A city where an event can take place, from the Events Hub's list (every Lithuanian city, and Online). */
export function CitySelect({ id, value, onChange, placeholder }: { id?: string; value: string; onChange: (city: string) => void; placeholder?: string }) {
  const t = useT();
  const { data } = useApi<{ cities: string[] }>('/events/meta');
  const cities = data?.cities ?? (value ? [value] : []);
  return (
    <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)} aria-label={placeholder}>
      {placeholder && <option value="" disabled>{placeholder}</option>}
      {(!value || cities.includes(value) ? cities : [value, ...cities]).map((c) => <option key={c} value={c}>{c === 'Online' ? t('Online') : c}</option>)}
    </select>
  );
}

const ymd = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vilnius' }).format(d);

/** The left sidebar on /events: checkboxes per group and a date range. Collapses behind a button on small screens. */
export function EventFilters({ value, onChange, meta }: { value: EventFilterState; onChange: (f: EventFilterState) => void; meta?: { cities: string[]; audiences: string[]; topics: string[] } }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [now] = useState(() => Date.now());
  const set = <K extends keyof EventFilterState>(k: K) => (v: EventFilterState[K]) => onChange({ ...value, [k]: v });
  const range = (days: number) => onChange({ ...value, from: ymd(new Date(now)), to: ymd(new Date(now + days * 86_400_000)) });
  const n = activeCount(value);
  return (
    <aside className={`eventfilters ${open ? 'open' : ''}`}>
      <button type="button" className="btn secondary small filtertoggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? t('Hide filters') : n ? t('Filters ({n})', { n }) : t('Filters')}</button>
      <div className="filterbody">
        <div className="between"><b className="small">{t('Filters')}</b>{n > 0 && <button type="button" className="textbtn" onClick={() => onChange({ ...NO_FILTERS, q: value.q })}>{t('Clear all')}</button>}</div>
        <fieldset className="filtergroup">
          <legend>{t('Date')}</legend>
          <label className="small">{t('From')}<input className="field" type="date" value={value.from} onChange={(e) => set('from')(e.target.value)} /></label>
          <label className="small">{t('To')}<input className="field" type="date" value={value.to} min={value.from || undefined} onChange={(e) => set('to')(e.target.value)} /></label>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="chip" onClick={() => range(0)}>{t('Today')}</button>
            <button type="button" className="chip" onClick={() => range(7)}>{t('Next 7 days')}</button>
            <button type="button" className="chip" onClick={() => range(30)}>{t('Next 30 days')}</button>
          </div>
        </fieldset>
        <Group title="City" options={(meta?.cities ?? []).map((x) => [x, x === 'Online' ? 'Online' : x])} value={value.city} onChange={set('city')} />
        <Group title="Topics" options={(meta?.topics ?? []).map((x) => [x, x])} value={value.topic} onChange={set('topic')} />
        <Group title="Audience" options={(meta?.audiences ?? []).map((x) => [x, x])} value={value.audience} onChange={set('audience')} />
        <Group title="Format" options={FORMATS} value={value.format} onChange={set('format')} />
        <Group title="Price" options={PRICES} value={value.price} onChange={set('price')} />
        <Group title="Language" options={LANGS} value={value.lang} onChange={set('lang')} />
      </div>
    </aside>
  );
}
