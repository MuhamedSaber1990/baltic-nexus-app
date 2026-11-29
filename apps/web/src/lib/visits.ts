/** Types and labels for the visit manager and the visitor's agenda. */

export const SECTORS = ['FINTECH', 'LIFESCI', 'GBS', 'VC', 'OTHER'] as const;
export const STATUSES = ['RFI_RECEIVED', 'PLANNED', 'IN_PROGRESS', 'AWAITING_FEEDBACK', 'COMPLETED', 'CANCELLED'] as const;
/** Same rule as the server: forward in the order, or cancel while the visit is open. */
export function canMove(from: string, to: string): boolean {
  if (from === 'COMPLETED' || from === 'CANCELLED') return false;
  if (to === 'CANCELLED') return true;
  const order: readonly string[] = STATUSES.filter((x) => x !== 'CANCELLED');
  return order.indexOf(from) >= 0 && order.indexOf(to) > order.indexOf(from);
}
export const VISITOR_TYPES = ['COMPANY', 'CONSULTANT', 'INVESTOR'] as const;
export const KINDS = ['MEETING', 'ACTIVITY', 'FLIGHT', 'HOTEL', 'TRANSPORT', 'MEAL'] as const;
export const BOOKABLE = ['MEAL', 'HOTEL', 'TRANSPORT'];
export const COST_CATEGORIES = ['HOTEL', 'MEALS', 'TRANSPORT', 'VENUE', 'GIFTS', 'OTHER'] as const;

/** English labels; pages pass them through t() for Lithuanian. */
export const SECTOR_LABEL: Record<string, string> = { FINTECH: 'Fintech', LIFESCI: 'Life sciences', GBS: 'Business services', VC: 'Venture capital', OTHER: 'Other' };
export const STATUS_LABEL: Record<string, string> = {
  RFI_RECEIVED: 'RFI received', PLANNED: 'Planned', IN_PROGRESS: 'In progress', AWAITING_FEEDBACK: 'Awaiting feedback', COMPLETED: 'Completed', CANCELLED: 'Cancelled',
};
export const STATUS_TONE: Record<string, string> = { RFI_RECEIVED: '', PLANNED: 'info', IN_PROGRESS: 'warn', AWAITING_FEEDBACK: 'warn', COMPLETED: 'ok', CANCELLED: 'bad' };
export const VISITOR_LABEL: Record<string, string> = { COMPANY: 'Company delegation', CONSULTANT: 'Site-selection consultant', INVESTOR: 'Investor or fund' };
export const KIND_LABEL: Record<string, string> = { MEETING: 'Meeting', ACTIVITY: 'Activity', FLIGHT: 'Flight', HOTEL: 'Hotel', TRANSPORT: 'Transport', MEAL: 'Meal' };
export const KIND_ICON: Record<string, string> = { MEETING: '◉', ACTIVITY: '◆', FLIGHT: '✈', HOTEL: '⌂', TRANSPORT: '⇄', MEAL: '☕' };
export const BOOKING_LABEL: Record<string, string> = { NOT_REQUESTED: 'Not requested', REQUESTED: 'Requested', CONFIRMED: 'Confirmed' };
export const COST_LABEL: Record<string, string> = { HOTEL: 'Hotel', MEALS: 'Meals', TRANSPORT: 'Transport', VENUE: 'Venue', GIFTS: 'Gifts', OTHER: 'Other' };
export const TIER_LABEL: Record<string, string> = { DIAMOND: 'Diamond', GOLD: 'Gold', SILVER: 'Silver', BRONZE: 'Bronze', UNRATED: 'Not rated' };
export const ORG_KIND_LABEL: Record<string, string> = { BUSINESS: 'Business', STARTUP: 'Startup', INVESTOR_FIRM: 'Investor', GOVERNMENT_AGENCY: 'Public agency', STARTUP_HUB: 'Startup hub' };
export const EMAIL_LABEL: Record<string, string> = { agenda_update: 'Agenda update', reminder: 'Reminder', thank_you: 'Thank you', custom: 'Custom email', share: 'Agenda link' };
export const DETAIL_LABEL: Record<string, string> = {
  airline: 'Airline', flightNo: 'Flight no.', from: 'From', to: 'To', departs: 'Departs', arrives: 'Arrives', name: 'Name', address: 'Address',
  checkIn: 'Check-in', checkOut: 'Check-out', reference: 'Reference', provider: 'Provider', people: 'People',
};
export const DETAIL_KEYS: Record<string, string[]> = {
  FLIGHT: ['airline', 'flightNo', 'from', 'to', 'departs', 'arrives'], HOTEL: ['name', 'address', 'checkIn', 'checkOut', 'reference'],
  TRANSPORT: ['provider', 'reference', 'people'], MEAL: ['provider', 'reference', 'people'], MEETING: [], ACTIVITY: [],
};

export interface LinkedOrg { id: string; slug: string; name: string; category: string; address: string | null; city: string | null; website: string | null; trustTier: string }
export interface LinkedPerson { id: string; name: string; headline: string | null; organization: string | null; role: string | null }
export interface LinkedEvent { id: string; title: string; startsAt: string; endsAt: string | null; venue: string | null; city: string }

export interface VisitorItem {
  id: string; kind: string; startTime: string | null; endTime: string | null; title: string; location: string | null; note: string | null;
  details: Record<string, string> | null; org: LinkedOrg | null; person: LinkedPerson | null; event: LinkedEvent | null;
}
export interface VisitorAgenda {
  refNo: string; company: string; visitorType: string; location: string | null; startDate: string; endDate: string; finalAt: string | null;
  delegates: { name: string; title: string | null; organization: string | null }[];
  days: { date: string; items: VisitorItem[] }[];
  host: { name: string; place: string; placeLt: string };
}

export interface VisitRow {
  id: string; refNo: string; company: string; sector: string; visitorType: string; consultant: string | null; consultantFirm: string | null; location: string | null;
  startDate: string; endDate: string; status: string; rfiRef: string | null; shared: boolean; items: number; delegates: number; pendingProposals: number;
  institutions: { orgId: string; name: string; confirmed: boolean }[];
}

export interface AgendaItem {
  id: string; date: string; startTime: string | null; endTime: string | null; kind: string; title: string; location: string | null; ownerOrgId: string | null; ownerOrg: string | null;
  details: Record<string, string> | null; linkedOrg: LinkedOrg | null; linkedPerson: LinkedPerson | null; linkedEvent: LinkedEvent | null;
  bookingStatus: string; publicNote: string | null; internalNote: string | null; vipVisible: boolean; sortOrder: number;
}

export interface VisitDetail {
  id: string; refNo: string; company: string; sector: string; visitorType: string; goals: string | null; consultant: string | null; consultantFirm: string | null;
  location: string | null; startDate: string; endDate: string; status: string; rfi: { id: string; refNo: string; company: string } | null; agendaFinalAt: string | null; shared: boolean;
  npsScore: number | null; createdAt: string;
  viewer: { internal: boolean; documents: boolean; orgId: string | null };
  institutions: { orgId: string; name: string; slug: string; isHost: boolean; confirmedAt: string | null; confirmedBy: string | null }[];
  delegates: { id: string; name: string; title: string | null; organization: string | null; isPrimary: boolean; registered: boolean; email: string | null }[];
  items: AgendaItem[];
  proposals: { id: string; orgId: string; org: string | null; proposedBy: string | null; date: string; startTime: string | null; title: string; location: string | null; note: string | null; status: string; decidedAt: string | null; createdAt: string }[];
  statusEvents: { id: string; status: string; by: string | null; note: string | null; createdAt: string }[];
  documents: { id: string; filename: string; mimeType: string; sizeBytes: number; uploadedBy: string | null; createdAt: string }[] | null;
  internal: null | {
    emails: { id: string; template: string; subject: string; recipients: string[]; sentBy: string | null; sentAt: string }[];
    tasks: { id: string; title: string; assigneeId: string | null; assignee: string | null; assigneeLabel: string | null; dueDate: string | null; done: boolean; doneAt: string | null }[];
    costs: { id: string; category: string; description: string; amountEur: number; paidBy: string | null; createdAt: string }[];
    costTotals: { byCategory: Record<string, number>; total: number };
    hours: { id: string; userId: string; user: string | null; hours: number; note: string | null; createdAt: string }[];
    hoursTotals: { byUser: { userId: string; user: string | null; total: number }[]; total: number };
    recipients: { key: string; name: string; email: string; kind: 'delegate' | 'staff'; org: string | null }[];
    surveys: { id: string; delegate: string | null; respondedAt: string | null; nps: number | null; comment: string | null }[];
  };
}

export interface VisitMeta {
  sectors: string[]; statuses: string[]; visitorTypes: string[]; kinds: string[]; costCategories: string[]; emailTemplates: string[];
  institutions: { id: string; name: string; slug: string }[]; host: { id: string | null; name: string; city: string | null };
  templates: { id: string; name: string; sector: string; days: number }[];
  rfis: { id: string; refNo: string; company: string; sector: string }[];
  staff: { id: string; name: string; level: string }[];
}

/** Calendar dates are plain YYYY-MM-DD; shown as dates at noon so no time zone moves them. */
export const asDate = (d: string) => `${d}T12:00:00Z`;
/** Every date from start to end, inclusive. */
export function daysBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${start}T00:00:00Z`); d <= new Date(`${end}T00:00:00Z`) && out.length < 60; d = new Date(d.getTime() + 86_400_000)) out.push(d.toISOString().slice(0, 10));
  return out;
}
export const eurAmount = (n: number) => `€${n.toLocaleString('en-US').replace(/,/g, ' ')}`;

const DOMAIN_TYPOS: Record<string, string> = {
  'gamil.com': 'gmail.com', 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com',
  'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmail.co': 'hotmail.com', 'hotmail.con': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outloook.com': 'outlook.com', 'outlook.con': 'outlook.com',
  'yaho.com': 'yahoo.com', 'yahho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com',
};
/** The address with a common mail domain spelt right, when the domain looks misspelt ("gamil.com"); otherwise null. */
export function emailTypo(email: string): string | null {
  const at = email.lastIndexOf('@');
  const fixed = at > 0 ? DOMAIN_TYPOS[email.slice(at + 1).trim().toLowerCase()] : undefined;
  return fixed ? `${email.slice(0, at + 1).trim()}${fixed}` : null;
}

