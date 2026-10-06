const TZ = 'Europe/Vilnius';
export const fmtDate = (d: string | Date, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...o }).format(new Date(d));
export const fmtTime = (d: string | Date) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(d));
export const fmtDateTime = (d: string | Date) => `${fmtDate(d)} · ${fmtTime(d)}`;
export const monthShort = (d: string | Date) => fmtDate(d, { month: 'short' }).toUpperCase();
export const dayNum = (d: string | Date) => fmtDate(d, { day: '2-digit' });
export const eur = (n?: number | null) => n == null ? '' : n >= 1_000_000 ? `€${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M` : n >= 1000 ? `€${Math.round(n / 1000)}K` : `€${n}`;
export const label = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
/** Value for <input type="datetime-local"> in Vilnius time. */
export function toLocalInput(d: string | Date) {
  const p = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(d));
  return p.replace(' ', 'T');
}
/** Interpret a datetime-local value as Vilnius time and return an ISO string. */
export function fromLocalInput(v: string) {
  const guess = new Date(v + ':00Z');
  const inTz = new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(guess).replace(' ', 'T') + 'Z');
  return new Date(guess.getTime() - (inTz.getTime() - guess.getTime())).toISOString();
}
