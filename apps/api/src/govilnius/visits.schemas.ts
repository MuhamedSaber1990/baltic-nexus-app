import { z } from 'zod';
import { AGENDA_KINDS, COST_CATEGORIES, VISIT_SECTORS, VISIT_STATUSES, VISITOR_TYPES } from './visit-access.js';
import { EMAIL_TEMPLATES } from './visit-mail.js';

export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD').refine((s) => !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()), 'Not a valid date');
export const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use the format HH:MM');
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === undefined ? undefined : v || null));
const uuid = z.string().uuid();

export const delegateBody = z.object({
  name: text(120).min(1),
  email: z.string().trim().toLowerCase().email().max(200).nullable().optional().or(z.literal('').transform(() => null)),
  title: optText(120),
  organization: optText(160),
  isPrimary: z.boolean().optional(),
});
export type DelegateBody = z.infer<typeof delegateBody>;

export const createVisitBody = z.object({
  company: text(160).min(1),
  sector: z.enum(VISIT_SECTORS),
  visitorType: z.enum(VISITOR_TYPES).default('COMPANY'),
  goals: optText(4000),
  consultant: optText(120),
  consultantFirm: optText(160),
  location: optText(200),
  startDate: dateStr,
  endDate: dateStr,
  status: z.enum(['RFI_RECEIVED', 'PLANNED']).default('PLANNED'),
  institutionIds: z.array(uuid).max(30).default([]),
  delegates: z.array(delegateBody).max(50).default([]),
  templateId: uuid.nullable().optional(),
  rfiId: uuid.nullable().optional(),
}).refine((b) => b.endDate >= b.startDate, { message: 'The visit must end on or after its first day.', path: ['endDate'] });
export type CreateVisitBody = z.infer<typeof createVisitBody>;

export const patchVisitBody = z.object({
  company: text(160).min(1).optional(),
  sector: z.enum(VISIT_SECTORS).optional(),
  visitorType: z.enum(VISITOR_TYPES).optional(),
  goals: optText(4000),
  consultant: optText(120),
  consultantFirm: optText(160),
  rfiId: uuid.nullable().optional(),
  location: optText(200),
  startDate: dateStr.optional(),
  endDate: dateStr.optional(),
});
export type PatchVisitBody = z.infer<typeof patchVisitBody>;

export const statusBody = z.object({ status: z.enum(VISIT_STATUSES), note: optText(500) });

const details = z.record(z.string(), z.union([z.string().max(200), z.number()])).nullable().optional();
export const itemBody = z.object({
  date: dateStr,
  startTime: timeStr.nullable().optional(),
  endTime: timeStr.nullable().optional(),
  kind: z.enum(AGENDA_KINDS).default('MEETING'),
  title: text(200).min(1),
  location: optText(200),
  ownerOrgId: uuid.nullable().optional(),
  details,
  linkedOrgId: uuid.nullable().optional(),
  linkedUserId: uuid.nullable().optional(),
  linkedEventId: uuid.nullable().optional(),
  publicNote: optText(1000),
  internalNote: optText(2000),
  vipVisible: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});
export const itemPatch = itemBody.partial().extend({ kind: z.enum(AGENDA_KINDS).optional(), vipVisible: z.boolean().optional() });
export type ItemBody = z.infer<typeof itemPatch>;

export const bookingBody = z.object({ status: z.enum(['NOT_REQUESTED', 'REQUESTED', 'CONFIRMED']) });

export const proposalBody = z.object({
  date: dateStr, startTime: timeStr.nullable().optional(), title: text(200).min(1), location: optText(200), note: optText(1000), orgId: uuid.nullable().optional(),
});

export const institutionBody = z.object({ orgId: uuid });

export const emailBody = z.object({
  template: z.enum(EMAIL_TEMPLATES),
  subject: optText(200),
  text: optText(8000),
  recipients: z.array(z.string().regex(/^[du]:[0-9a-f-]{36}$/)).min(1).max(100),
}).refine((b) => b.template !== 'custom' || (b.subject && b.text), { message: 'A custom email needs a subject and a text.', path: ['text'] });

export const taskBody = z.object({ title: text(200).min(1), assigneeId: uuid.nullable().optional(), assigneeLabel: optText(120), dueDate: dateStr.nullable().optional() });
export const taskPatch = taskBody.partial().extend({ done: z.boolean().optional() });

export const costBody = z.object({ category: z.enum(COST_CATEGORIES), description: text(200).min(1), amountEur: z.number().int().min(0).max(10_000_000), paidBy: optText(120) });
export const hoursBody = z.object({ userId: uuid.optional(), hours: z.number().min(0.25).max(200), note: optText(300) });

export const surveyBody = z.object({ nps: z.number().int().min(0).max(10), comment: optText(2000) });
