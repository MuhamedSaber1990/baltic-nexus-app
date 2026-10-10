import { createHmac } from 'node:crypto';
import { config } from '../config.js';
import { tr, type Locale } from '../common/i18n.js';

/**
 * The visitor's link token. It is derived from a server secret and the moment the agenda was last shared, so later
 * emails can repeat the same link while only its hash is stored; sharing again changes the moment and the old link stops working.
 */
export function vipToken(visitId: string, sharedAt: Date) {
  return createHmac('sha256', config().SESSION_SECRET).update(`vip:${visitId}:${sharedAt.getTime()}`).digest('base64url');
}
export const vipLink = (token: string) => `${config().WEB_ORIGIN}/v/${token}`;

export const EMAIL_TEMPLATES = ['agenda_update', 'reminder', 'thank_you', 'custom'] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

interface Ctx { company: string; refNo: string; startDate: string; endDate: string; location: string | null; link: string | null }

const fmt = (d: string, l: Locale) => new Intl.DateTimeFormat(l === 'lt' ? 'lt-LT' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

/** Default subjects, shown in the email form and used when the sender keeps them. */
export function templateSubject(template: EmailTemplate, c: Pick<Ctx, 'company'>, l: Locale) {
  switch (template) {
    case 'agenda_update': return tr(l, { en: `Updated agenda: ${c.company} visit to Vilnius`, lt: `Atnaujinta darbotvarkė: ${c.company} vizitas į Vilnių` });
    case 'reminder': return tr(l, { en: `Reminder: ${c.company} visit to Vilnius`, lt: `Priminimas: ${c.company} vizitas į Vilnių` });
    case 'thank_you': return tr(l, { en: `Thank you for visiting Vilnius`, lt: `Ačiū, kad aplankėte Vilnių` });
    default: return '';
  }
}

export const TEMPLATE_SUBJECTS = (company: string) => Object.fromEntries((['agenda_update', 'reminder', 'thank_you'] as const)
  .map((t) => [t, { en: templateSubject(t, { company }, 'en'), lt: templateSubject(t, { company }, 'lt') }]));

/** The email text for one recipient, in their language. */
export function templateText(template: EmailTemplate, c: Ctx, name: string, l: Locale, custom?: string) {
  const hi = tr(l, { en: `Hello ${name},`, lt: `Sveiki, ${name},` });
  const dates = `${fmt(c.startDate, l)} – ${fmt(c.endDate, l)}`;
  const where = c.location ? tr(l, { en: `\nPlace: ${c.location}`, lt: `\nVieta: ${c.location}` }) : '';
  const link = c.link ? tr(l, { en: `\n\nThe agenda, ready to print or save as PDF: ${c.link}`, lt: `\n\nDarbotvarkė, kurią galite atsispausdinti arba išsaugoti PDF: ${c.link}` }) : '';
  const sign = tr(l, { en: '\n\nKind regards,\nGo Vilnius', lt: '\n\nPagarbiai\n„Go Vilnius“' });
  const ref = `\n\n${c.refNo}`;
  switch (template) {
    case 'agenda_update':
      return `${hi}\n\n${tr(l, { en: `The agenda for the ${c.company} visit to Vilnius has been updated.`, lt: `${c.company} vizito į Vilnių darbotvarkė atnaujinta.` })}\n${tr(l, { en: 'Dates', lt: 'Datos' })}: ${dates}${where}${link}${sign}${ref}`;
    case 'reminder':
      return `${hi}\n\n${tr(l, { en: `A reminder that the ${c.company} visit to Vilnius is coming up.`, lt: `Primename, kad artėja ${c.company} vizitas į Vilnių.` })}\n${tr(l, { en: 'Dates', lt: 'Datos' })}: ${dates}${where}${link}${sign}${ref}`;
    case 'thank_you':
      return `${hi}\n\n${tr(l, { en: `Thank you for visiting Vilnius. We hope the meetings were useful and we're glad to help with the next steps.`, lt: 'Ačiū, kad aplankėte Vilnių. Tikimės, kad susitikimai buvo naudingi, ir mielai padėsime žengti kitus žingsnius.' })}${sign}${ref}`;
    default:
      return `${hi}\n\n${custom ?? ''}${sign}${ref}`;
  }
}
