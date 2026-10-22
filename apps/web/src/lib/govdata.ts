/** Types and labels for the visit manager's templates, RFI archive, Data Hub, feedback and staff screens. */
import type { T } from './i18n';

export const VISIT_SECTORS = ['FINTECH', 'LIFESCI', 'GBS', 'VC', 'OTHER'] as const;
export type VisitSector = (typeof VISIT_SECTORS)[number];
export const AGENDA_KINDS = ['MEETING', 'ACTIVITY', 'FLIGHT', 'HOTEL', 'TRANSPORT', 'MEAL'] as const;
export type AgendaKind = (typeof AGENDA_KINDS)[number];
export const GOV_LEVELS = ['LEAD', 'MEMBER', 'PARTNER', 'REGIONAL', 'IT_ADMIN'] as const;
export type GovLevel = (typeof GOV_LEVELS)[number];
export const RFI_STATUSES = ['NEW', 'ANSWERED', 'CLOSED'] as const;
export const GAP_COVERAGE = ['YES', 'PARTIAL', 'NO'] as const;
export const ISSUE_STATUSES = ['NEW', 'IN_PROGRESS', 'RESOLVED'] as const;

export const sectorLabel = (t: T, s: string) => ({ FINTECH: t('FinTech'), LIFESCI: t('Life sciences'), GBS: t('Business services (GBS)'), VC: t('Venture capital'), OTHER: t('Other') } as Record<string, string>)[s] ?? s;
export const kindLabel = (t: T, k: string) => ({ MEETING: t('Meeting'), ACTIVITY: t('Activity'), FLIGHT: t('Flight'), HOTEL: t('Hotel'), TRANSPORT: t('Transport'), MEAL: t('Meal') } as Record<string, string>)[k] ?? k;
export const levelLabel = (t: T, l: string) => ({ LEAD: t('Business unit lead'), MEMBER: t('Business unit member'), PARTNER: t('Partner institution'), REGIONAL: t('Regional agency'), IT_ADMIN: t('IT administrator') } as Record<string, string>)[l] ?? l;
export const rfiStatusLabel = (t: T, s: string) => ({ NEW: t('Waiting'), ANSWERED: t('Answered'), CLOSED: t('Closed') } as Record<string, string>)[s] ?? s;
export const coverageLabel = (t: T, c: string) => ({ YES: t('Yes'), PARTIAL: t('Partly'), NO: t('No') } as Record<string, string>)[c] ?? c;
export const issueStatusLabel = (t: T, s: string) => ({ NEW: t('New'), IN_PROGRESS: t('In progress'), RESOLVED: t('Resolved') } as Record<string, string>)[s] ?? s;
export const visitStatusLabel = (t: T, s: string) => ({ RFI_RECEIVED: t('RFI received'), PLANNED: t('Planned'), IN_PROGRESS: t('In progress'), AWAITING_FEEDBACK: t('Awaiting feedback'), COMPLETED: t('Completed'), CANCELLED: t('Cancelled') } as Record<string, string>)[s] ?? s;

export interface TemplateItem { startTime: string; title: string; kind: AgendaKind; owner?: string }
export interface TemplateDay { day: number; items: TemplateItem[] }
export interface AgendaTemplate { id: string; name: string; sector: VisitSector; days: TemplateDay[]; isSample: boolean; updatedAt: string }

export interface Rfi {
  id: string; refNo: string; company: string; contact: string | null; sector: VisitSector; receivedAt: string; questions: string | null; answer: string | null;
  status: 'NEW' | 'ANSWERED' | 'CLOSED'; isSample: boolean; _count?: { visits: number };
  visits?: { id: string; refNo: string; company: string; startDate: string; endDate: string; status: string }[];
}
export interface DataHubSection { id: string; title: string; description: string | null; scope: string | null; completeness: number; isSample: boolean; updatedAt: string }
export interface DataGap { id: string; need: string; coverage: 'YES' | 'PARTIAL' | 'NO'; priority: string; isSample: boolean }
export interface DataIssue { id: string; title: string; area: string; reportedBy: string | null; status: 'NEW' | 'IN_PROGRESS' | 'RESOLVED'; isSample: boolean; createdAt: string }

export interface FeedbackSummary {
  nps: number | null; answered: number; sent: number; responseRate: number | null; promoters: number; passives: number; detractors: number;
  visits: { id: string; refNo: string; company: string; startDate: string; endDate: string; status: string; sent: number; answered: number; nps: number | null }[];
  comments: { id: string; nps: number; comment: string; respondedAt: string; company: string; visitId: string; author: string | null }[];
  institutions: { id: string; note: string; createdAt: string; org: { id: string; name: string | null }; author: string | null; visit: { id: string; refNo: string; company: string } | null }[];
}

export interface Institution { id: string; name: string; slug: string; city: string | null; isSample: boolean; _count: { govStaff: number } }
export interface StaffRow { userId: string; name: string; email: string; status: string; level: GovLevel; institution: { id: string; name: string }; since: string }
export interface RoleRow { level: GovLevel; view: 'yes' | 'partial' | 'no'; edit: 'yes' | 'partial' | 'no'; approve: 'yes' | 'partial' | 'no'; admin: 'yes' | 'partial' | 'no'; actions: string[] }
export interface AuditRow { id: string; action: string; recordType: string; recordId: string; context: Record<string, unknown> | null; createdAt: string; actor: string | null }

/** A short sentence for an audit action. */
export function auditText(t: T, a: AuditRow) {
  const c = a.context ?? {};
  const name = String(c.name ?? c.title ?? c.refNo ?? c.need ?? '');
  const texts: Record<string, string> = {
    'gov.template.create': t('created the template {name}', { name }), 'gov.template.update': t('changed a template'), 'gov.template.delete': t('deleted the template {name}', { name }),
    'gov.rfi.create': t('registered {name}', { name }), 'gov.rfi.update': t('changed an RFI'), 'gov.rfi.answer': t('answered {name}', { name }), 'gov.rfi.close': t('closed {name}', { name }),
    'gov.datahub.section.create': t('added the Data Hub section {name}', { name }), 'gov.datahub.section.update': t('updated a Data Hub section'), 'gov.datahub.section.delete': t('removed a Data Hub section'),
    'gov.datahub.gap.create': t('added a data gap'), 'gov.datahub.gap.update': t('updated a data gap'), 'gov.datahub.gap.delete': t('removed a data gap'),
    'gov.feedback.institution': t('left institution feedback'), 'gov.issue.create': t('reported the issue {name}', { name }), 'gov.issue.status': t('changed an issue status'),
    'gov.user.grant': t('gave {name} access', { name }), 'gov.user.change': t('changed a staff level'), 'gov.user.remove': t('removed a person\'s access'),
    'gov.institution.create': t('added the institution {name}', { name }),
  };
  return texts[a.action] ?? a.action.replace(/^gov\./, '');
}
