'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icon';
import { apiUrl } from '@/lib/api';
import { useT } from '@/lib/i18n';

export interface CalendarItem { title: string; startsAt: string; endsAt?: string | null; details?: string | null; location?: string | null; link?: string }

const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const endOf = (i: CalendarItem) => new Date(i.endsAt ?? new Date(new Date(i.startsAt).getTime() + 2 * 3600_000).toISOString());
const detailsOf = (i: CalendarItem) => [i.details, i.link].filter(Boolean).join('\n\n');

export function googleUrl(i: CalendarItem) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: i.title, dates: `${utc(new Date(i.startsAt))}/${utc(endOf(i))}`, details: detailsOf(i), location: i.location ?? '' });
  return `https://calendar.google.com/calendar/render?${q}`;
}

export function outlookUrl(i: CalendarItem) {
  const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const q = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: i.title, startdt: iso(new Date(i.startsAt)), enddt: iso(endOf(i)), body: detailsOf(i), location: i.location ?? '' });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${q}`;
}

/** "Add to calendar": a small menu with Google Calendar, Outlook and an .ics file for Apple Calendar and other apps. */
export function AddToCalendar({ item, icsPath, small = true }: { item: CalendarItem; icsPath: string; small?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return (
    <div className="addcal" ref={box}>
      <button type="button" className={`btn secondary ${small ? 'small' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="calendar" size={15} />{t('Add to calendar')}</button>
      {open && <div className="addcal-menu" role="menu">
        <a role="menuitem" href={googleUrl(item)} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>Google Calendar</a>
        <a role="menuitem" href={outlookUrl(item)} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>Outlook</a>
        <a role="menuitem" href={apiUrl(icsPath)} onClick={() => setOpen(false)}>{t('Apple Calendar or other (.ics)')}</a>
      </div>}
    </div>
  );
}
