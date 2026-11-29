import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { AuditService } from '../common/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationService } from '../network/notifications.js';
import { hashToken, newToken } from '../common/tokens.js';
import { addDays } from '../common/time.js';
import { tr, type Locale } from '../common/i18n.js';
import { config } from '../config.js';
import type { AuthUser } from '../common/auth.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AGENDA_KINDS, day, VisitAccessService, ymd, type VisitAccess } from './visit-access.js';
import { cleanDetails, loadLinks } from './visits.agenda.js';
import { templateSubject, templateText, vipLink, vipToken, type EmailTemplate } from './visit-mail.js';
import { placeOf, signature } from './host.js';
import type { CreateVisitBody } from './visits.schemas.js';
import { canMoveVisit } from './visits.status.js';

const SURVEY_DAYS = 30;
const loc = (l: string | null | undefined): Locale => (l === 'lt' ? 'lt' : 'en');
export const visitLink = (id: string) => `/govilnius/visits?visit=${id}`;

/** NPS: share of promoters (9-10) minus share of detractors (0-6), from -100 to 100. */
export function nps(scores: number[]) {
  if (!scores.length) return null;
  const promoters = scores.filter((s) => s >= 9).length;
  const detractors = scores.filter((s) => s <= 6).length;
  return Math.round(((promoters - detractors) / scores.length) * 100);
}

@Injectable()
export class VisitsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService,
    readonly notify: NotificationService, private readonly access: VisitAccessService) {}

  /** People with a visit-manager level at these institutions. */
  staffOf(orgIds: string[]) {
    return this.prisma.govAccess.findMany({ where: { orgId: { in: orgIds }, user: { status: 'ACTIVE' } },
      select: { orgId: true, level: true, user: { select: { id: true, email: true, displayName: true, locale: true } } } });
  }

  async notifyOrgStaff(orgIds: string[], title: string, visitId: string, exceptUserId?: string) {
    for (const s of await this.staffOf(orgIds)) {
      if (s.user.id !== exceptUserId) await this.notify.notify(s.user.id, 'gov.visit', title, { link: visitLink(visitId) });
    }
  }

  /** Next reference number for the year: GV-2026-001, GV-2026-002, ... */
  private async nextRef(year: number) {
    const prefix = `GV-${year}-`;
    const rows = await this.prisma.visit.findMany({ where: { refNo: { startsWith: prefix } }, select: { refNo: true } });
    const max = rows.reduce((m, r) => Math.max(m, Number(r.refNo.slice(prefix.length)) || 0), 0);
    return `${prefix}${String(max + 1).padStart(3, '0')}`;
  }

  async create(u: AuthUser, b: CreateVisitBody) {
    const host = await this.access.host();
    const orgIds = [...new Set([...(host.id ? [host.id] : []), ...b.institutionIds])];
    const orgs = await this.prisma.organization.findMany({ where: { id: { in: orgIds }, kind: 'GOVERNMENT_AGENCY' }, select: { id: true, name: true, slug: true } });
    if (orgs.length !== orgIds.length) throw new BadRequestException('Institutions must be government agencies listed in the visit manager.');
    if (b.rfiId && !(await this.prisma.rfi.findUnique({ where: { id: b.rfiId } }))) throw new BadRequestException('That RFI does not exist.');
    const template = b.templateId ? await this.prisma.agendaTemplate.findUnique({ where: { id: b.templateId } }) : null;
    if (b.templateId && !template) throw new BadRequestException('That template does not exist.');
    const emails = b.delegates.map((d) => d.email).filter((e): e is string => !!e);
    const users = new Map((await this.prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true, email: true } })).map((x) => [x.email, x.id]));

    const start = day(b.startDate);
    const items: Prisma.AgendaItemCreateManyVisitInput[] = [];
    if (template && Array.isArray(template.days)) {
      for (const d of template.days as { day?: number; items?: { startTime?: string; endTime?: string; title?: string; kind?: string; owner?: string }[] }[]) {
        const n = Math.max(1, Number(d.day) || 1);
        (d.items ?? []).forEach((it, i) => {
          if (!it.title) return;
          const kind = (AGENDA_KINDS as readonly string[]).includes(it.kind ?? '') ? it.kind as (typeof AGENDA_KINDS)[number] : 'MEETING';
          const owner = it.owner ? orgs.find((o) => o.slug === it.owner || o.name.toLowerCase() === it.owner!.toLowerCase()) : undefined;
          items.push({ date: addDays(start, n - 1), startTime: /^\d{2}:\d{2}$/.test(it.startTime ?? '') ? it.startTime : null, endTime: /^\d{2}:\d{2}$/.test(it.endTime ?? '') ? it.endTime : null,
            kind, title: String(it.title).slice(0, 200), ownerOrgId: owner?.id ?? null, sortOrder: i });
        });
      }
    }

    for (let attempt = 0; ; attempt++) {
      const refNo = await this.nextRef(start.getUTCFullYear());
      try {
        const v = await this.prisma.$transaction(async (tx) => {
          const v = await tx.visit.create({ data: {
            refNo, company: b.company, sector: b.sector, visitorType: b.visitorType, goals: b.goals, consultant: b.consultant, consultantFirm: b.consultantFirm,
            location: b.location, startDate: start, endDate: day(b.endDate), status: b.status, rfiId: b.rfiId ?? null, createdById: u.id,
            leadUserId: u.gov?.level === 'LEAD' ? u.id : null,
            institutions: { create: orgIds.map((orgId) => ({ orgId })) },
            delegates: { create: b.delegates.map((d, i) => ({ name: d.name, email: d.email ?? null, title: d.title, organization: d.organization,
              isPrimary: d.isPrimary ?? i === 0, userId: d.email ? users.get(d.email) ?? null : null })) },
            items: { create: items },
            statusEvents: { create: { status: b.status, byId: u.id, note: template ? `Template: ${template.name}` : null } },
          } });
          await this.audit.record(`user:${u.id}`, 'gov.visit.create', 'Visit', v.id, { refNo, templateId: template?.id ?? null }, tx);
          return v;
        });
        await this.notifyOrgStaff(orgIds.filter((o) => o !== host.id), `Your institution was added to the ${b.company} visit`, v.id, u.id);
        return v;
      } catch (e) {
        if (attempt < 5 && (e as { code?: string }).code === 'P2002') continue;
        throw e;
      }
    }
  }

  /** The visit as the person may see it. */
  async detail(u: AuthUser, a: VisitAccess) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: a.visitId }, include: {
      rfi: { select: { id: true, refNo: true, company: true } },
      institutions: { include: { org: { select: { id: true, name: true, slug: true } } }, orderBy: { addedAt: 'asc' } },
      delegates: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
      items: { orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] },
      proposals: { orderBy: { createdAt: 'desc' }, take: 100 },
      statusEvents: { orderBy: { createdAt: 'asc' } },
    } });
    const userIds = new Set<string>([...v.statusEvents.map((s) => s.byId), ...v.proposals.map((p) => p.proposedById), ...v.institutions.map((i) => i.timePlaceConfirmedBy)].filter((x): x is string => !!x));
    const [links, host, internalData, documents] = await Promise.all([
      loadLinks(this.prisma, v.items),
      this.access.host(),
      a.internal ? Promise.all([
        this.prisma.visitEmail.findMany({ where: { visitId: v.id }, orderBy: { sentAt: 'desc' } }),
        this.prisma.visitTask.findMany({ where: { visitId: v.id }, orderBy: [{ doneAt: { sort: 'asc', nulls: 'first' } }, { dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }] }),
        this.prisma.visitCost.findMany({ where: { visitId: v.id }, orderBy: { createdAt: 'asc' } }),
        this.prisma.visitHours.findMany({ where: { visitId: v.id }, orderBy: { createdAt: 'asc' } }),
        this.staffOf(v.institutions.map((i) => i.orgId)),
        this.prisma.visitSurvey.findMany({ where: { visitId: v.id }, select: { id: true, respondedAt: true, nps: true, comment: true, delegate: { select: { name: true } } } }),
      ]) : null,
      a.documents ? this.prisma.visitDocument.findMany({ where: { visitId: v.id }, orderBy: { createdAt: 'desc' } }) : null,
    ]);
    for (const x of internalData?.[1] ?? []) if (x.assigneeId) userIds.add(x.assigneeId);
    for (const x of internalData?.[3] ?? []) userIds.add(x.userId);
    for (const x of documents ?? []) userIds.add(x.uploadedById);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, displayName: true } })).map((x) => [x.id, x.displayName]));
    const orgName = new Map<string, string>(v.institutions.map((i) => [i.orgId, i.org.name]));

    const base = {
      id: v.id, refNo: v.refNo, company: v.company, sector: v.sector, visitorType: v.visitorType, goals: v.goals, consultant: v.consultant, consultantFirm: v.consultantFirm,
      location: v.location, startDate: ymd(v.startDate), endDate: ymd(v.endDate), status: v.status, rfi: v.rfi, agendaFinalAt: v.agendaFinalAt, shared: !!v.shareTokenHash,
      npsScore: a.internal ? v.npsScore : null, createdAt: v.createdAt,
      viewer: { internal: a.internal, documents: a.documents, orgId: a.orgId },
      institutions: v.institutions.map((i) => ({ orgId: i.orgId, name: i.org.name, slug: i.org.slug, isHost: i.orgId === host.id, confirmedAt: i.timePlaceConfirmedAt,
        confirmedBy: i.timePlaceConfirmedBy ? names.get(i.timePlaceConfirmedBy) ?? null : null })),
      delegates: v.delegates.map((d) => ({ id: d.id, name: d.name, title: d.title, organization: d.organization, isPrimary: d.isPrimary, registered: !!d.userId,
        email: a.internal ? d.email : null })),
      items: v.items.map((i) => ({ id: i.id, date: ymd(i.date), startTime: i.startTime, endTime: i.endTime, kind: i.kind, title: i.title, location: i.location,
        ownerOrgId: i.ownerOrgId, ownerOrg: i.ownerOrgId ? orgName.get(i.ownerOrgId) ?? null : null, details: cleanDetails(i.kind, i.details),
        linkedOrg: i.linkedOrgId ? links.org.get(i.linkedOrgId) ?? null : null, linkedPerson: i.linkedUserId ? links.person.get(i.linkedUserId) ?? null : null,
        linkedEvent: i.linkedEventId ? links.event.get(i.linkedEventId) ?? null : null,
        bookingStatus: i.bookingStatus, publicNote: i.publicNote, internalNote: a.internal ? i.internalNote : null, vipVisible: i.vipVisible, sortOrder: i.sortOrder })),
      proposals: v.proposals.map((p) => ({ id: p.id, orgId: p.orgId, org: orgName.get(p.orgId) ?? null, proposedBy: names.get(p.proposedById) ?? null, date: ymd(p.date),
        startTime: p.startTime, title: p.title, location: p.location, note: p.note, status: p.status, decidedAt: p.decidedAt, createdAt: p.createdAt })),
      statusEvents: v.statusEvents.map((s) => ({ id: s.id, status: s.status, by: s.byId ? names.get(s.byId) ?? null : null, note: s.note, createdAt: s.createdAt })),
      documents: documents?.map((d) => ({ id: d.id, filename: d.filename, mimeType: d.mimeType, sizeBytes: d.sizeBytes, uploadedBy: names.get(d.uploadedById) ?? null, createdAt: d.createdAt })) ?? null,
    };
    if (!internalData) return { ...base, internal: null };
    const [emails, tasks, costs, hours, staff, surveys] = internalData;
    const byCategory: Record<string, number> = {};
    for (const c of costs) byCategory[c.category] = (byCategory[c.category] ?? 0) + c.amountEur;
    const hoursByUser: Record<string, number> = {};
    for (const h of hours) hoursByUser[h.userId] = (hoursByUser[h.userId] ?? 0) + h.hours;
    return { ...base, internal: {
      emails: emails.map((e) => ({ id: e.id, template: e.template, subject: e.subject, recipients: e.recipients, sentBy: e.sentById ? names.get(e.sentById) ?? null : null, sentAt: e.sentAt })),
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, assigneeId: t.assigneeId, assignee: t.assigneeId ? names.get(t.assigneeId) ?? null : t.assigneeLabel, assigneeLabel: t.assigneeLabel,
        dueDate: t.dueDate ? ymd(t.dueDate) : null, done: !!t.doneAt, doneAt: t.doneAt })),
      costs: costs.map((c) => ({ id: c.id, category: c.category, description: c.description, amountEur: c.amountEur, paidBy: c.paidBy, createdAt: c.createdAt })),
      costTotals: { byCategory, total: costs.reduce((s, c) => s + c.amountEur, 0) },
      hours: hours.map((h) => ({ id: h.id, userId: h.userId, user: names.get(h.userId) ?? null, hours: h.hours, note: h.note, createdAt: h.createdAt })),
      hoursTotals: { byUser: Object.entries(hoursByUser).map(([userId, total]) => ({ userId, user: names.get(userId) ?? null, total })), total: hours.reduce((s, h) => s + h.hours, 0) },
      recipients: [
        ...v.delegates.filter((d) => d.email).map((d) => ({ key: `d:${d.id}`, name: d.name, email: d.email!, kind: 'delegate' as const, org: d.organization })),
        ...staff.map((s) => ({ key: `u:${s.user.id}`, name: s.user.displayName, email: s.user.email, kind: 'staff' as const, org: orgName.get(s.orgId) ?? null })),
      ],
      surveys: surveys.map((s) => ({ id: s.id, delegate: s.delegate?.name ?? null, respondedAt: s.respondedAt, nps: s.nps, comment: s.comment })),
    } };
  }

  /** The visitor link of a shared agenda, or null. */
  async currentLink(visitId: string) {
    const v = await this.prisma.visit.findUnique({ where: { id: visitId }, select: { agendaFinalAt: true, shareTokenHash: true } });
    if (!v?.agendaFinalAt || !v.shareTokenHash) return null;
    const token = vipToken(visitId, v.agendaFinalAt);
    return hashToken(token) === v.shareTokenHash ? vipLink(token) : null;
  }

  async changeStatus(u: AuthUser, visitId: string, status: string, note: string | null | undefined) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: { institutions: true, delegates: { include: { surveys: { select: { id: true } } } } } });
    if (v.status === status) throw new BadRequestException('The visit already has this status.');
    if (!canMoveVisit(v.status, status)) throw new BadRequestException('A visit can only move forward, or be cancelled while it is open.');
    await this.prisma.$transaction(async (tx) => {
      await tx.visit.update({ where: { id: visitId }, data: { status: status as typeof v.status } });
      await tx.visitStatusEvent.create({ data: { visitId, status: status as typeof v.status, byId: u.id, note: note ?? null } });
      await this.audit.record(`user:${u.id}`, 'gov.visit.status', 'Visit', visitId, { from: v.status, to: status }, tx);
    });
    const range = `${ymd(v.startDate)} – ${ymd(v.endDate)}`;
    const host = await this.access.host();
    const p = placeOf(host);
    if (status === 'PLANNED' || status === 'CANCELLED') {
      for (const s of await this.staffOf(v.institutions.map((i) => i.orgId))) {
        const l = loc(s.user.locale);
        const subject = status === 'PLANNED'
          ? tr(l, { en: `Visit planned: ${v.company} (${range})`, lt: `Suplanuotas vizitas: ${v.company} (${range})` })
          : tr(l, { en: `Visit cancelled: ${v.company} (${range})`, lt: `Vizitas atšauktas: ${v.company} (${range})` });
        const text = status === 'PLANNED'
          ? tr(l, { en: `Hello ${s.user.displayName},\n\nThe ${v.company} visit (${v.refNo}) is planned for ${range}${v.location ? ` in ${v.location}` : ''}. Please confirm the dates and place for your institution and add your agenda proposals:\n${config().WEB_ORIGIN}${visitLink(v.id)}\n\n${signature(host, 'en')}`,
            lt: `Sveiki, ${s.user.displayName},\n\n${v.company} vizitas (${v.refNo}) suplanuotas ${range}${v.location ? `, vieta: ${v.location}` : ''}. Patvirtinkite savo institucijos laiką ir vietą bei pateikite darbotvarkės pasiūlymus:\n${config().WEB_ORIGIN}${visitLink(v.id)}\n\n${signature(host, 'lt')}` })
          : tr(l, { en: `Hello ${s.user.displayName},\n\nThe ${v.company} visit (${v.refNo}, ${range}) has been cancelled.\n\n${signature(host, 'en')}`,
            lt: `Sveiki, ${s.user.displayName},\n\n${v.company} vizitas (${v.refNo}, ${range}) atšauktas.\n\n${signature(host, 'lt')}` });
        await this.mail.send({ key: `visit-status:${visitId}:${status}:${Date.now()}:${s.user.id}`, type: 'gov.visit.status', to: s.user.email, subject, text, relatedType: 'Visit', relatedId: visitId });
        if (s.user.id !== u.id) await this.notify.notify(s.user.id, 'gov.visit', subject, { link: visitLink(visitId) });
      }
    }
    if (status === 'COMPLETED') {
      const users = new Map((await this.prisma.user.findMany({ where: { id: { in: v.delegates.map((d) => d.userId).filter((x): x is string => !!x) } }, select: { id: true, locale: true } })).map((x) => [x.id, x.locale]));
      for (const d of v.delegates) {
        if (!d.email || d.surveys.length) continue;
        const token = newToken();
        const s = await this.prisma.visitSurvey.create({ data: { visitId, delegateId: d.id, tokenHash: hashToken(token), expiresAt: addDays(new Date(), SURVEY_DAYS) } });
        const l = loc(d.userId ? users.get(d.userId) : 'en');
        await this.mail.send({ key: `visit-survey:${s.id}`, type: 'gov.visit.survey', to: d.email, relatedType: 'Visit', relatedId: visitId,
          subject: tr(l, { en: `How was your visit to ${p.en}?`, lt: `Kaip sekėsi vizitas ${p.ltLoc}?` }),
          text: tr(l, { en: `Hello ${d.name},\n\nThank you for visiting ${p.en}. One question, under a minute: how likely are you to recommend ${p.en} to a colleague?\n${config().WEB_ORIGIN}/v/survey/${token}\n\nThe link works for ${SURVEY_DAYS} days.\n\n${signature(host, 'en')}`,
            lt: `Sveiki, ${d.name},\n\nAčiū, kad aplankėte ${p.ltAcc}. Vienas klausimas, užtruks mažiau nei minutę: kaip tikėtina, kad rekomenduotumėte ${p.ltAcc} kolegai?\n${config().WEB_ORIGIN}/v/survey/${token}\n\nNuoroda galioja ${SURVEY_DAYS} dienų.\n\n${signature(host, 'lt')}` }) });
      }
    }
    return { ok: true };
  }

  /** Marks the agenda final and sends the visitor link. Calling again makes a new link; the old one stops working. */
  async share(u: AuthUser, visitId: string) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: { delegates: true } });
    const now = new Date();
    const token = vipToken(visitId, now);
    await this.prisma.visit.update({ where: { id: visitId }, data: { agendaFinalAt: now, shareTokenHash: hashToken(token) } });
    await this.audit.record(`user:${u.id}`, v.shareTokenHash ? 'gov.visit.share_rotate' : 'gov.visit.share', 'Visit', visitId);
    const link = vipLink(token);
    const host = await this.access.host();
    const p = placeOf(host);
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: v.delegates.map((d) => d.userId).filter((x): x is string => !!x) } }, select: { id: true, locale: true } })).map((x) => [x.id, x.locale]));
    const sent: string[] = [];
    for (const d of v.delegates) {
      if (!d.email) continue;
      const l = loc(d.userId ? users.get(d.userId) : 'en');
      await this.mail.send({ key: `visit-share:${visitId}:${now.getTime()}:${d.id}`, type: 'gov.visit.share', to: d.email, relatedType: 'Visit', relatedId: visitId,
        subject: tr(l, { en: `Your agenda for the visit to ${p.en}`, lt: `Jūsų vizito į ${p.ltAcc} darbotvarkė` }),
        text: tr(l, { en: `Hello ${d.name},\n\nYour agenda for the ${v.company} visit to ${p.en} is ready. Open it here, no account needed; you can also download it as a PDF:\n${link}\n\nKind regards,\n${signature(host, 'en')}`,
          lt: `Sveiki, ${d.name},\n\n${v.company} vizito į ${p.ltAcc} darbotvarkė parengta. Ją galite atidaryti be paskyros ir atsisiųsti PDF formatu:\n${link}\n\nPagarbiai\n${signature(host, 'lt')}` })
          + (d.userId ? tr(l, { en: `\n\nYou also find it on Baltic Nexus under your visits: ${config().WEB_ORIGIN}/visits/${visitId}`, lt: `\n\nJą taip pat rasite Baltic Nexus, skiltyje „Jūsų vizitai“: ${config().WEB_ORIGIN}/visits/${visitId}` }) : '') });
      sent.push(`${d.name} <${d.email}>`);
      if (d.userId) await this.notify.notify(d.userId, 'gov.visit.shared', `Your agenda for the ${v.company} visit is ready`, { link: `/visits/${visitId}` });
    }
    if (sent.length) await this.prisma.visitEmail.create({ data: { visitId, template: 'share', subject: 'Agenda link', recipients: sent, sentById: u.id } });
    return { link, sentTo: sent.length };
  }

  async sendEmail(u: AuthUser, visitId: string, b: { template: EmailTemplate; subject?: string | null; text?: string | null; recipients: string[] }) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: { delegates: true, institutions: true } });
    const staff = await this.staffOf(v.institutions.map((i) => i.orgId));
    const delegateUsers = new Map((await this.prisma.user.findMany({ where: { id: { in: v.delegates.map((d) => d.userId).filter((x): x is string => !!x) } }, select: { id: true, locale: true } })).map((x) => [x.id, x.locale]));
    const to: { key: string; name: string; email: string; locale: Locale }[] = [];
    for (const r of new Set(b.recipients)) {
      const id = r.slice(2);
      if (r.startsWith('d:')) {
        const d = v.delegates.find((x) => x.id === id);
        if (!d?.email) throw new BadRequestException('A chosen delegate has no email address.');
        to.push({ key: r, name: d.name, email: d.email, locale: loc(d.userId ? delegateUsers.get(d.userId) : 'en') });
      } else {
        const s = staff.find((x) => x.user.id === id);
        if (!s) throw new BadRequestException('A chosen recipient is not part of this visit.');
        to.push({ key: r, name: s.user.displayName, email: s.user.email, locale: loc(s.user.locale) });
      }
    }
    if (!to.length) throw new NotFoundException('Choose at least one recipient.');
    const link = b.template === 'agenda_update' || b.template === 'reminder' ? await this.currentLink(visitId) : null;
    const ctx = { company: v.company, refNo: v.refNo, startDate: ymd(v.startDate), endDate: ymd(v.endDate), location: v.location, link, host: await this.access.host() };
    const shownSubject = b.subject || templateSubject(b.template, ctx, 'en');
    const log = await this.prisma.visitEmail.create({ data: { visitId, template: b.template, subject: shownSubject, recipients: to.map((r) => `${r.name} <${r.email}>`), sentById: u.id } });
    for (const r of to) {
      await this.mail.send({ key: `visit-email:${log.id}:${r.key}`, type: 'gov.visit.email', to: r.email, relatedType: 'Visit', relatedId: visitId,
        subject: b.subject || templateSubject(b.template, ctx, r.locale), text: templateText(b.template, ctx, r.name, r.locale, b.text ?? undefined) });
    }
    await this.audit.record(`user:${u.id}`, 'gov.visit.email', 'Visit', visitId, { template: b.template, recipients: to.length });
    return { id: log.id, sent: to.length };
  }
}
