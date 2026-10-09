/** Minimal iCalendar (RFC 5545) writer for event downloads and the personal subscription feed. */
export interface IcsItem {
  uid: string;
  start: Date;
  end: Date;
  title: string;
  location?: string | null;
  description?: string | null;
  url?: string | null;
  status?: 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED';
  sequence?: number;
  updated?: Date;
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');

/** Lines longer than 75 octets continue on the next line after a space, without splitting a character. */
export function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function buildCalendar(name: string, items: IcsItem[], now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Baltic Nexus//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escape(name)}`, 'X-WR-TIMEZONE:Europe/Vilnius'];
  for (const i of items) {
    lines.push('BEGIN:VEVENT', `UID:${i.uid}`, `DTSTAMP:${stamp(i.updated ?? now)}`, `DTSTART:${stamp(i.start)}`, `DTEND:${stamp(i.end)}`, `SUMMARY:${escape(i.title)}`);
    if (i.location) lines.push(`LOCATION:${escape(i.location)}`);
    if (i.description || i.url) lines.push(`DESCRIPTION:${escape([i.description, i.url].filter(Boolean).join('\n\n'))}`);
    if (i.url) lines.push(`URL:${i.url}`);
    lines.push(`STATUS:${i.status ?? 'CONFIRMED'}`, `SEQUENCE:${i.sequence ?? 0}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
