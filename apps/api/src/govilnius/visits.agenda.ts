import { fromZonedTime } from 'date-fns-tz';
import type { PrismaService } from '../prisma.service.js';
import type { IcsItem } from '../calendar/ics.js';
import { ymd } from './visit-access.js';
import { loadHost, placeOf } from './host.js';

/** Detail fields each kind of agenda item may carry. Anything else in `details` is dropped. */
export const DETAIL_KEYS: Record<string, readonly string[]> = {
  FLIGHT: ['airline', 'flightNo', 'from', 'to', 'departs', 'arrives'],
  HOTEL: ['name', 'address', 'checkIn', 'checkOut', 'reference'],
  TRANSPORT: ['provider', 'reference', 'people'],
  MEAL: ['provider', 'reference', 'people'],
  MEETING: [],
  ACTIVITY: [],
};

export function cleanDetails(kind: string, details: unknown): Record<string, string> | null {
  if (!details || typeof details !== 'object') return null;
  const out: Record<string, string> = {};
  for (const k of DETAIL_KEYS[kind] ?? []) {
    const v = (details as Record<string, unknown>)[k];
    if (v !== undefined && v !== null && String(v).trim()) out[k] = String(v).trim().slice(0, 200);
  }
  return Object.keys(out).length ? out : null;
}

export interface LinkedOrg { id: string; slug: string; name: string; category: string; address: string | null; city: string | null; website: string | null; trustTier: string }
export interface LinkedPerson { id: string; name: string; headline: string | null; organization: string | null; role: string | null }
export interface LinkedEvent { id: string; title: string; startsAt: Date; endsAt: Date | null; venue: string | null; city: string }

/** Looks up the platform organizations, people and events that agenda items point to. */
export async function loadLinks(prisma: PrismaService, items: { linkedOrgId: string | null; linkedUserId: string | null; linkedEventId: string | null }[]) {
  const ids = (k: 'linkedOrgId' | 'linkedUserId' | 'linkedEventId') => [...new Set(items.map((i) => i[k]).filter((x): x is string => !!x))];
  const [orgs, users, events] = await Promise.all([
    prisma.organization.findMany({ where: { id: { in: ids('linkedOrgId') } },
      select: { id: true, slug: true, name: true, kind: true, address: true, city: true, website: true, trustTier: true } }),
    prisma.user.findMany({ where: { id: { in: ids('linkedUserId') } }, select: { id: true, displayName: true, profile: { select: { headline: true } },
      pageMemberships: { where: { status: 'ACTIVE' }, take: 1, orderBy: { requestedAt: 'asc' }, select: { title: true, page: { select: { name: true } } } } } }),
    prisma.event.findMany({ where: { id: { in: ids('linkedEventId') } }, select: { id: true, title: true, startsAt: true, endsAt: true, venueName: true, city: true } }),
  ]);
  return {
    org: new Map<string, LinkedOrg>(orgs.map((o) => [o.id, { id: o.id, slug: o.slug, name: o.name, category: o.kind, address: o.address, city: o.city, website: o.website, trustTier: o.trustTier }])),
    person: new Map<string, LinkedPerson>(users.map((p) => [p.id, { id: p.id, name: p.displayName, headline: p.profile?.headline ?? null,
      organization: p.pageMemberships[0]?.page.name ?? null, role: p.pageMemberships[0]?.title ?? null }])),
    event: new Map<string, LinkedEvent>(events.map((e) => [e.id, { id: e.id, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, venue: e.venueName, city: e.city }])),
  };
}

export type VisitorItem = {
  id: string; kind: string; startTime: string | null; endTime: string | null; title: string; location: string | null; note: string | null;
  details: Record<string, string> | null; org: LinkedOrg | null; person: LinkedPerson | null; event: LinkedEvent | null;
};
export type VisitorAgenda = {
  refNo: string; company: string; visitorType: string; location: string | null; startDate: string; endDate: string; finalAt: Date | null;
  delegates: { name: string; title: string | null; organization: string | null }[];
  days: { date: string; items: VisitorItem[] }[];
  /** Who prepared the agenda and where the visit goes. */
  host: { name: string; place: string; placeLt: string };
};

/**
 * What the visitor sees: only items marked visible to the visitor, grouped by day, with the people and places they meet.
 * Never internal notes, proposals, costs, tasks, documents or emails.
 */
export async function visitorAgenda(prisma: PrismaService, visitId: string): Promise<VisitorAgenda | null> {
  const v = await prisma.visit.findUnique({ where: { id: visitId }, include: {
    delegates: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }], select: { name: true, title: true, organization: true } },
    items: { where: { vipVisible: true }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] },
  } });
  if (!v) return null;
  const links = await loadLinks(prisma, v.items);
  const days = new Map<string, VisitorItem[]>();
  for (const i of v.items) {
    const d = ymd(i.date);
    if (!days.has(d)) days.set(d, []);
    days.get(d)!.push({ id: i.id, kind: i.kind, startTime: i.startTime, endTime: i.endTime, title: i.title, location: i.location, note: i.publicNote,
      details: cleanDetails(i.kind, i.details),
      org: i.linkedOrgId ? links.org.get(i.linkedOrgId) ?? null : null,
      person: i.linkedUserId ? links.person.get(i.linkedUserId) ?? null : null,
      event: i.linkedEventId ? links.event.get(i.linkedEventId) ?? null : null });
  }
  const host = await loadHost(prisma);
  return { refNo: v.refNo, company: v.company, visitorType: v.visitorType, location: v.location, startDate: ymd(v.startDate), endDate: ymd(v.endDate),
    finalAt: v.agendaFinalAt, delegates: v.delegates, days: [...days].map(([date, items]) => ({ date, items })),
    host: { name: host.name, place: placeOf(host).en, placeLt: placeOf(host).ltAcc } };
}

/**
 * The visitor's agenda as calendar entries. Items without a start time are left out; an item without an end time
 * takes one hour. The ids match the personal calendar feed, so a calendar that has both shows each item once.
 */
export function agendaIcsItems(a: VisitorAgenda, link: string): IcsItem[] {
  return a.days.flatMap((d) => d.items.filter((i) => i.startTime).map((i) => {
    const at = (hhmm: string) => fromZonedTime(`${d.date}T${hhmm}:00`, 'Europe/Vilnius');
    const start = at(i.startTime!);
    const end = i.endTime && at(i.endTime) > start ? at(i.endTime) : new Date(start.getTime() + 3600_000);
    return { uid: `visit-item-${i.id}@baltic-nexus`, start, end, title: i.title, location: i.location, description: i.note, url: link };
  }));
}
