import { fromZonedTime } from 'date-fns-tz';
import { detectCity } from '../rules.js';

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, '’').replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/&#124;/g, '|').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/​/g, '')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

/** Mathematical-alphanumeric "fancy" letters (used for bold in social posts) back to plain ASCII. */
export function plainLetters(s: string): string {
  return s.replace(/[\u{1D400}-\u{1D7FF}]/gu, (ch) => {
    const cp = ch.codePointAt(0)!;
    const blocks = [0x1d400, 0x1d434, 0x1d468, 0x1d49c, 0x1d4d0, 0x1d504, 0x1d538, 0x1d56c, 0x1d5a0, 0x1d5d4, 0x1d608, 0x1d63c, 0x1d670];
    for (const b of blocks) { const o = cp - b; if (o >= 0 && o < 52) return String.fromCharCode(o < 26 ? 65 + o : 97 + o - 26); }
    if (cp >= 0x1d7ce && cp <= 0x1d7ff) return String((cp - 0x1d7ce) % 10);
    return ch;
  });
}

function month(m: string) { return MONTHS[m.slice(0, 3).toLowerCase()]; }
function to24(t: string, ampm?: string) {
  let [h, m] = t.split(':').map(Number) as [number, number];
  if (ampm) { const pm = /pm/i.test(ampm); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function at(y: number, mo: number, d: number, hm = '00:00', tz = 'Europe/Vilnius') {
  return fromZonedTime(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T${hm}:00`, tz);
}

/**
 * A day without a known time: stored at 09:00 Vilnius time (18:00 on the last day) so it sorts and compares like
 * other events, and marked all-day so the time is never shown. `ymd` is "2026-11-03".
 */
export function allDayOn(ymd: string, endYmd?: string): ParsedWhen {
  const [y, mo, d] = ymd.split('-').map(Number) as [number, number, number];
  const end = endYmd && endYmd !== ymd ? (endYmd.split('-').map(Number) as [number, number, number]) : undefined;
  return { startsAt: at(y, mo, d, '09:00'), endsAt: end ? at(end[0], end[1], end[2], '18:00') : undefined, index: 0, allDay: true };
}

export interface ParsedWhen { startsAt: Date; endsAt?: Date; index: number; allDay: boolean }

/**
 * Event date in the header of a Startup Lithuania event page, e.g.
 * "Oct 15, 18:00", "Oct 24, 10:00, 22:00", "Nov 09, 09:00 - Nov 12, 20:00".
 * The year is inferred from the reference date (the feed's publish date).
 */
export function parseHeaderDate(text: string, ref: Date): ParsedWhen | undefined {
  const re = new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2}),\\s*(\\d{1,2}:\\d{2})(?:,\\s*(\\d{1,2}:\\d{2}))?(?:\\s*-\\s*${MONTH_RE}\\s+(\\d{1,2}),\\s*(\\d{1,2}:\\d{2}))?`);
  const m = re.exec(text);
  if (!m) return undefined;
  const mo = month(m[1]!)!; const d = Number(m[2]);
  let y = ref.getUTCFullYear();
  if (at(y, mo, d) < new Date(ref.getTime() - 60 * 86_400_000)) y += 1;
  const startsAt = at(y, mo, d, to24(m[3]!));
  let endsAt: Date | undefined;
  if (m[5]) { const mo2 = month(m[5])!; endsAt = at(mo2 < mo ? y + 1 : y, mo2, Number(m[6]), to24(m[7]!)); }
  else if (m[4] && m[4] !== m[3]) endsAt = at(y, mo, d, to24(m[4]));
  return { startsAt, endsAt, index: m.index, allDay: false };
}

/** Dates written in prose: "7 October 2026", "October 9–11, 2026", "October 13th, 2026, from 3:00 PM to 6:30 PM", "21 October 2026 · 13:00–15:00". */
export function parseProseDate(text: string): ParsedWhen | undefined {
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*[–-]\\s*(\\d{1,2}))?\\s+${MONTH_RE}\\s+(\\d{4})`).exec(text);
  const md = new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*[–-]\\s*(\\d{1,2}))?,?\\s+(\\d{4})`).exec(text);
  let y: number, mo: number, d1: number, d2: number | undefined, idx: number, end: number;
  const pick = !dm ? md : !md ? dm : (dm.index <= md.index ? dm : md);
  if (!pick) return undefined;
  if (pick === dm) { d1 = Number(dm[1]); d2 = dm[2] ? Number(dm[2]) : undefined; mo = month(dm[3]!)!; y = Number(dm[4]); }
  else { mo = month(md![1]!)!; d1 = Number(md![2]); d2 = md![3] ? Number(md![3]) : undefined; y = Number(md![4]); }
  idx = pick.index; end = idx + pick[0].length;
  const after = text.slice(end, end + 60);
  const tm = /(\d{1,2}:\d{2})\s*(AM|PM)?(?:\s*(?:to|–|-)\s*(\d{1,2}:\d{2})\s*(AM|PM)?)?/i.exec(after);
  if (tm) {
    const s = at(y, mo, d1, to24(tm[1]!, tm[2]));
    const e = tm[3] ? at(y, mo, d2 ?? d1, to24(tm[3], tm[4] ?? tm[2])) : undefined;
    return { startsAt: s, endsAt: e, index: idx, allDay: false };
  }
  return { startsAt: at(y, mo, d1, '09:00'), endsAt: d2 ? at(y, mo, d2, '18:00') : undefined, index: idx, allDay: true };
}

const LT_MONTHS = ['sausio', 'vasario', 'kovo', 'balandžio', 'gegužės', 'birželio', 'liepos', 'rugpjūčio', 'rugsėjo', 'spalio', 'lapkričio', 'gruodžio'];
const LT_MONTH_RE = `(${LT_MONTHS.join('|')})`;

/**
 * Lithuanian prose dates: "2026 m. spalio 24 d.", "spalio 24 d." (year from the reference date), "2026-10-24" and
 * "24.10.2026", each with an optional time or time range after it ("10:00", "10:00–12:00", "10 val.").
 */
export function parseLtDate(text: string, ref = new Date()): ParsedWhen | undefined {
  const t = text.replace(/\s+/g, ' ');
  const first = firstLtDate(t, ref);
  if (!first || !first.allDay) return first;
  // The first mention may give only the day ("lapkričio 20 dieną atidaroma ...") while a later one adds the hour.
  const day = (w: ParsedWhen) => w.startsAt.toLocaleDateString('sv-SE', { timeZone: 'Europe/Vilnius' });
  for (let from = first.index + 1, i = 0; i < 5; i++) {
    const next = firstLtDate(t.slice(from), ref);
    if (!next) break;
    if (!next.allDay && day(next) === day(first)) return { ...next, endsAt: next.endsAt ?? first.endsAt, index: first.index };
    from += next.index + 1;
  }
  return first;
}

/** The first date in the text that is not a deadline, with the time written right after it, if any. */
function firstLtDate(text: string, ref: Date): ParsedWhen | undefined {
  const t = text.replace(/\s+/g, ' ');
  // A date after "iki" (until) is a deadline, for registration or applications, not the day of the event.
  const first = (re: RegExp) => {
    for (const m of t.matchAll(re)) if (!/\biki (?:\d{4} m\. ?)?$/i.test(t.slice(Math.max(0, m.index - 16), m.index))) return m as RegExpExecArray;
    return undefined;
  };
  const full = first(new RegExp(`\\b(\\d{4}) m\\. ?${LT_MONTH_RE} (\\d{1,2})(?: ?[–-] ?(\\d{1,2}))? (?:d\\.|dien[ąa](?![\\p{L}]))`, 'giu'));
  const short = first(new RegExp(`\\b${LT_MONTH_RE} (\\d{1,2})(?: ?[–-] ?(\\d{1,2}))? (?:d\\.|dien[ąa](?![\\p{L}]))`, 'giu'));
  const isoDate = first(/\b(\d{4})-(\d{2})-(\d{2})\b/g);
  const dotted = first(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g);
  const picks = [full, short, isoDate, dotted].filter((m): m is RegExpExecArray => !!m).sort((a, b) => a.index - b.index);
  const pick = picks[0];
  if (!pick) return undefined;
  let y: number, mo: number, d1: number, d2: number | undefined;
  if (pick === full) { y = Number(full[1]); mo = LT_MONTHS.indexOf(full[2]!.toLowerCase()) + 1; d1 = Number(full[3]); d2 = full[4] ? Number(full[4]) : undefined; }
  else if (pick === short) {
    mo = LT_MONTHS.indexOf(short[1]!.toLowerCase()) + 1; d1 = Number(short[2]); d2 = short[3] ? Number(short[3]) : undefined;
    y = ref.getUTCFullYear();
    // A month already well past at the reference date means next year's event.
    if (at(y, mo, d1).getTime() < ref.getTime() - 60 * 86_400_000) y++;
  } else if (pick === isoDate) { y = Number(isoDate[1]); mo = Number(isoDate[2]); d1 = Number(isoDate[3]); }
  else { d1 = Number(dotted![1]); mo = Number(dotted![2]); y = Number(dotted![3]); }
  if (mo < 1 || mo > 12 || d1 < 1 || d1 > 31) return undefined;
  const end = pick.index + pick[0].length;
  if (pick === isoDate) {
    // "2026-11-03 00:00 – 2026-11-04 00:00": some sites write a range of whole days with midnight as the time.
    const range = /^ (\d{1,2}):(\d{2}) ?[–-] ?(?:(\d{4})-(\d{2})-(\d{2}) )?(\d{1,2}):(\d{2})(?!\d)/.exec(t.slice(end, end + 40));
    if (range) {
      const ymd = `${isoDate[1]}-${isoDate[2]}-${isoDate[3]}`;
      const endYmd = range[3] ? `${range[3]}-${range[4]}-${range[5]}` : ymd;
      if (Number(range[1]) === 0 && Number(range[2]) === 0 && Number(range[6]) === 0 && Number(range[7]) === 0) return { ...allDayOn(ymd, endYmd), index: pick.index };
      const hm = (h: string, m: string) => `${h.padStart(2, '0')}:${m}`;
      const [ey, em, ed] = endYmd.split('-').map(Number) as [number, number, number];
      return { startsAt: at(y, mo, d1, hm(range[1]!, range[2]!)), endsAt: at(ey, em, ed, hm(range[6]!, range[7]!)), index: pick.index, allDay: false };
    }
  }
  // Lithuanian pages write "14:30", "14 val." or "14.30 val.". The end hour must not be the start of a year ("10:00 – 2026-…").
  // The time is looked for right after the date, but not past another date: "... rugsėjo 10 d. Registracija iki rugsėjo 9 d. 17.00 val."
  const after = t.slice(end, end + 40).split(new RegExp(`(?:\\biki )?\\b${LT_MONTH_RE}\\b`, 'i'))[0]!;
  const tm = /(\d{1,2})(?:[:.](\d{2})(?: ?val\.?)?| val\.?)(?: ?(?:–|-|iki) ?(\d{1,2})(?!\d)(?:[:.](\d{2})(?: ?val\.?)?| val\.?)?)?/.exec(after);
  // A time that cannot exist (an hour of 30 read from a stray number) means no time is known.
  const real = (h?: string, m?: string) => h !== undefined && Number(h) <= 23 && Number(m ?? 0) <= 59;
  if (tm && Number(tm[1]) === 0 && (tm[2] ?? '00') === '00' && !tm[3]) return { startsAt: at(y, mo, d1, '09:00'), endsAt: undefined, index: pick.index, allDay: true };
  if (tm && real(tm[1], tm[2])) {
    const hm = (h: string, m?: string) => `${h.padStart(2, '0')}:${(m ?? '00').padStart(2, '0')}`;
    const s = at(y, mo, d1, hm(tm[1]!, tm[2]));
    const e = tm[3] && real(tm[3], tm[4]) ? at(y, mo, d2 ?? d1, hm(tm[3], tm[4])) : undefined;
    return { startsAt: s, endsAt: e, index: pick.index, allDay: false };
  }
  return { startsAt: at(y, mo, d1, '09:00'), endsAt: d2 ? at(y, mo, d2, '18:00') : undefined, index: pick.index, allDay: true };
}

export interface ParsedPlace { venueName?: string; city?: string; isOnline: boolean }

/** Location from labelled lines ("Location:", "Where?", "take place at") with a fallback to text near the date. */
export function parsePlace(text: string, nearDateIndex?: number): ParsedPlace {
  const t = text.replace(/\s+/g, ' ');
  const isOnline = /\b(free online|online event|online (tech|conference|summit)|virtual(ly)?|webinar|livestream)\b/i.test(t);
  const labelled = [
    /Location:\s*(.+?)(?=\s+(?:More information|Organi[sz]ers?|Date|Registration|Info)\b|$)/i,
    /Where\?\s*(.+?)(?=\s+(?:Dress code|What|Who|When|Registration)\b|$)/i,
    /(?:will take place|takes place|is held) (?:at|in) (?:the )?(.+?)(?:\.|$)/i,
    /Venue:\s*(.+?)(?=\s+(?:Date|Time|More)\b|\.|$)/i,
  ];
  for (const re of labelled) {
    const m = re.exec(t);
    if (m) {
      const venue = m[1]!.trim().replace(/\s*complex$/i, '').slice(0, 140);
      return { venueName: venue, city: detectCity(venue) ?? detectCity(t.slice(Math.max(0, m.index - 40), m.index + 200)), isOnline };
    }
  }
  if (nearDateIndex !== undefined) {
    const near = t.slice(nearDateIndex, nearDateIndex + 160);
    const c = detectCity(near);
    if (c) return { city: c, isOnline };
  }
  if (isOnline) return { isOnline };
  // Last resort: whole text, ignoring organisation names that contain a city.
  const c = detectCity(t.replace(/Vilnius Founders|Startup Lithuania/gi, ' '));
  return { city: c, isOnline };
}

export function parseOrganizer(text: string): string | undefined {
  const t = text.replace(/\s+/g, ' ');
  const m = /Organi[sz]ers?:\s*([^,.;]+)/i.exec(t) ?? /\bJoin ([A-Z][\w&-]*(?: [A-Z][\w&-]*){0,3}) (?:for|and)\b/.exec(t);
  return m?.[1]?.trim().slice(0, 100);
}
