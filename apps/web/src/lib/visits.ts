export const SECTORS: Record<string, string> = {
  AI_DATA: 'AI and data', SOFTWARE_SAAS: 'Software and SaaS', FINTECH: 'Fintech', HEALTH_LIFE_SCIENCES: 'Health and life sciences', CLIMATE_ENERGY: 'Climate and energy',
  MANUFACTURING_HARDWARE: 'Manufacturing and hardware', MOBILITY_LOGISTICS: 'Mobility and logistics', CONSUMER_RETAIL: 'Consumer and retail', FOOD_AGRICULTURE: 'Food and agriculture',
  CYBERSECURITY: 'Cybersecurity', OTHER: 'Other',
};
export const STAGES: Record<string, string> = { IDEA: 'Idea', PRE_SEED: 'Pre-seed', SEED: 'Seed', SERIES_A: 'Series A', SERIES_B_PLUS: 'Series B+', OTHER: 'Other' };
export const ITEM_TYPES: Record<string, string> = { MEETING: 'Meeting', SITE_VISIT: 'Site visit', EVENT: 'Event', TRANSFER: 'Transfer', MEAL: 'Meal', FREE: 'Free time' };

export interface AgendaItem {
  id: string; type: string; title: string; startsAt: string; endsAt: string; location: string | null; status: string; notes: string | null; internalNotes?: string | null;
  partner: { id: string; name: string } | null; contact: { name: string; role: string | null } | null; startup: { name?: string; anonymous?: string; offPlatform: boolean } | null;
  event: { id: string; title: string } | null; invitation?: { id: string; status: string; expiresAt: string } | null;
  changeRequests?: { id: string; proposedStartsAt: string; proposedEndsAt: string; message: string | null; status: string }[];
}

/** Group agenda items by Vilnius calendar day. */
export function byDay<T extends { startsAt: string }>(items: T[]) {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vilnius', weekday: 'long', day: 'numeric', month: 'long' });
  const m = new Map<string, T[]>();
  for (const i of [...items].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    const k = fmt.format(new Date(i.startsAt)); m.set(k, [...(m.get(k) ?? []), i]);
  }
  return [...m.entries()];
}

/** Calendar days of a visit as YYYY-MM-DD strings (dates stored as UTC midnight). */
export function visitDays(start: string, end: string) {
  const out: string[] = []; const d = new Date(start.slice(0, 10) + 'T00:00:00Z'); const last = new Date(end.slice(0, 10) + 'T00:00:00Z');
  while (d <= last) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
