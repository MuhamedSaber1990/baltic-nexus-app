import { formatInTimeZone } from 'date-fns-tz';

export const VILNIUS = 'Europe/Vilnius';
/** Calendar date (YYYY-MM-DD) in Europe/Vilnius, used for the firm daily request limit. */
export function vilniusDate(d = new Date()): string { return formatInTimeZone(d, VILNIUS, 'yyyy-MM-dd'); }
export function addDays(d: Date, days: number): Date { return new Date(d.getTime() + days * 86_400_000); }
