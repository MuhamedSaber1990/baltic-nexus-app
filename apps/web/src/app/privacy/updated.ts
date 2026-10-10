import { site } from '@/lib/site';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The "last updated" date of the legal pages in the reader's language. */
export function updatedOn(locale: 'en' | 'lt') {
  const m = /^(\d{1,2}) (\w+) (\d{4})$/.exec(site.updated);
  const month = m ? MONTHS.indexOf(m[2]!) : -1;
  if (!m || month < 0) return site.updated;
  return new Intl.DateTimeFormat(locale === 'lt' ? 'lt-LT' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(Number(m[3]), month, Number(m[1]), 12)));
}
