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
  const c = detectCity(t.replace(/Vilnius Founders|Startup Lithuania|Tech-Park Kaunas/gi, ' '));
  return { city: c, isOnline };
}

export function parseOrganizer(text: string): string | undefined {
  const t = text.replace(/\s+/g, ' ');
  const m = /Organi[sz]ers?:\s*([^,.;]+)/i.exec(t) ?? /\bJoin ([A-Z][\w&-]*(?: [A-Z][\w&-]*){0,3}) (?:for|and)\b/.exec(t);
  return m?.[1]?.trim().slice(0, 100);
}
