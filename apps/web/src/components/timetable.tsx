'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { fromLocalInput } from '@/lib/format';
import { useFormat, useT } from '@/lib/i18n';

const TZ = 'Europe/Vilnius';
const HOUR_PX = 48;

export interface AgendaItem {
  kind: 'event' | 'meeting' | 'visit' | string; id: string; title: string; startsAt: string; endsAt: string; location: string; status: string; link?: string;
  mine?: boolean; with?: { id: string; displayName: string }; note?: string | null; mode?: string;
}

/** YYYY-MM-DD of a moment, in Vilnius. */
export const dayKey = (d: Date | string | number) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
export function addDays(key: string, n: number) { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
/** Monday is 0. */
export const weekday = (key: string) => (new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7;
/** The UTC moment a Vilnius day starts. */
export const dayStart = (key: string) => new Date(fromLocalInput(`${key}T00:00`));

/** Where an item lives on the site: events and visits have pages; meetings are opened in place. */
export function itemHref(i: AgendaItem): string | null {
  if (i.kind === 'event') return `/events/${i.id}`;
  if (i.link) { try { const u = new URL(i.link, 'http://x'); return u.pathname === '/calendar' ? null : u.pathname + u.search; } catch { return null; } }
  return null;
}

interface Segment { item: AgendaItem; top: number; bottom: number; lane: number; lanes: number }

/** Pieces of each item that fall on this day, in minutes from midnight, with side-by-side lanes for overlaps. */
function segments(items: AgendaItem[], key: string): Segment[] {
  const start = dayStart(key).getTime();
  const end = dayStart(addDays(key, 1)).getTime();
  const segs = items.map((item) => {
    const s = Math.max(new Date(item.startsAt).getTime(), start);
    const e = Math.min(Math.max(new Date(item.endsAt).getTime(), new Date(item.startsAt).getTime() + 15 * 60_000), end);
    return { item, top: (s - start) / 60_000, bottom: (e - start) / 60_000, lane: 0, lanes: 1 };
  }).filter((x) => x.bottom > x.top).sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  let cluster: Segment[] = [];
  let clusterEnd = -1;
  const close = () => { const n = Math.max(1, ...cluster.map((c) => c.lane + 1)); for (const c of cluster) c.lanes = n; cluster = []; };
  for (const s of segs) {
    if (s.top >= clusterEnd) { close(); clusterEnd = -1; }
    const used = new Set(cluster.filter((c) => c.bottom > s.top).map((c) => c.lane));
    let lane = 0; while (used.has(lane)) lane++;
    s.lane = lane; cluster.push(s); clusterEnd = Math.max(clusterEnd, s.bottom);
  }
  close();
  return segs;
}

/** A week or day grid: hours down the side, days across, one block per event, meeting or visit item. */
export function Timetable({ days, items, today, selected, onSelect, tone }: { days: string[]; items: AgendaItem[]; today: string; selected?: string; onSelect: (i: AgendaItem) => void; tone: (i: AgendaItem) => string }) {
  const t = useT();
  const f = useFormat();
  const perDay = days.map((d) => segments(items, d));
  const all = perDay.flat();
  const firstHour = Math.min(7, ...all.map((s) => Math.floor(s.top / 60)));
  const lastHour = Math.max(22, ...all.map((s) => Math.ceil(s.bottom / 60)));
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const height = hours.length * HOUR_PX;
  return (
    <div className="timetable-scroll">
      <div className="timetable" style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(${days.length > 1 ? 110 : 220}px, 1fr))` }}>
        <div className="tt-corner" />
        {days.map((d) => <div key={d} className={`tt-dayhead ${d === today ? 'today' : ''}`}>{f.date(`${d}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'short' })}</div>)}
        <div className="tt-hours" style={{ height }}>{hours.map((h) => <div key={h} style={{ height: HOUR_PX }}>{String(h).padStart(2, '0')}:00</div>)}</div>
        {days.map((d, di) => (
          <div key={d} className={`tt-day ${d === today ? 'today' : ''}`} style={{ height, backgroundSize: `100% ${HOUR_PX}px` }}>
            {perDay[di]!.map((s) => {
              const i = s.item;
              const style = { top: ((s.top - firstHour * 60) / 60) * HOUR_PX, height: Math.max(20, ((s.bottom - s.top) / 60) * HOUR_PX - 2), left: `calc(${(s.lane / s.lanes) * 100}% + 2px)`, width: `calc(${100 / s.lanes}% - 4px)` };
              const label: ReactNode = <><span className="tt-time">{f.time(i.startsAt)}</span> {i.kind === 'meeting' && i.with ? t('Meeting with {name}', { name: i.with.displayName }) : i.kind === 'visit' ? t('Visit: {title}', { title: i.title }) : i.title}</>;
              const cls = `tt-block ${i.kind} ${tone(i)} ${selected === `${i.kind}-${i.id}` ? 'sel' : ''}`;
              const href = itemHref(i);
              return href ? <Link key={`${i.kind}-${i.id}`} href={href} className={cls} style={style} title={i.title}>{label}</Link>
                : <button key={`${i.kind}-${i.id}`} type="button" className={cls} style={style} title={i.title} onClick={() => onSelect(i)}>{label}</button>;
            })}
          </div>))}
      </div>
    </div>
  );
}
