import { Injectable, OnModuleInit } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { MailService } from '../mail/mail.service.js';
import { hashToken, newToken } from '../common/tokens.js';
import { addDays } from '../common/time.js';
import { config } from '../config.js';

const RETENTION_MONTHS = 24;

/** Hourly visit maintenance. Every step re-reads PostgreSQL state, so repeated runs are safe. */
@Injectable()
export class VisitJobs implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService, private readonly mail: MailService) {}
  onModuleInit() { this.queue.register('visits.maintenance', () => this.run()); }

  async run(now = new Date()) {
    return { reminders: await this.reminders(now), feedback: await this.feedbackRequests(now), expired: await this.expireInvitations(now), anonymized: await this.retention(now) };
  }

  /** Remind partner contacts 24 hours before a confirmed slot. */
  async reminders(now: Date) {
    const items = await this.prisma.visitAgendaItem.findMany({ where: { status: 'CONFIRMED', reminderSentAt: null, partnerOrganizationId: { not: null },
      startsAt: { gte: addDays(now, 0.9), lte: addDays(now, 1.1) }, visit: { status: { in: ['CONFIRMED', 'IN_PROGRESS', 'PLANNING'] } } },
      include: { partner: { include: { contacts: { where: { active: true } } } }, visit: true } });
    for (const it of items) {
      for (const c of it.partner!.contacts) await this.mail.send({ key: `reminder:${it.id}:${c.id}`, type: 'visit.partner_reminder', to: c.email,
        subject: `Reminder: ${it.title} tomorrow`, text: `Hello ${c.name},\n\nA reminder of your meeting tomorrow, ${formatInTimeZone(it.startsAt, 'Europe/Vilnius', 'EEE d MMM HH:mm')}, as part of "${it.visit.title}".${it.location ? `\nLocation: ${it.location}` : ''}\n` });
      await this.prisma.visitAgendaItem.update({ where: { id: it.id }, data: { reminderSentAt: now } });
    }
    return items.length;
  }

  /** The day after a visit ends: mark it completed and ask the guest and partners for feedback. */
  async feedbackRequests(now: Date) {
    const visits = await this.prisma.visit.findMany({ where: { status: { in: ['CONFIRMED', 'IN_PROGRESS'] }, endDate: { lt: new Date(formatInTimeZone(now, 'Europe/Vilnius', 'yyyy-MM-dd') + 'T00:00:00Z') } },
      include: { guests: true, agendaItems: { where: { status: 'CONFIRMED', partnerOrganizationId: { not: null } }, include: { partner: { include: { contacts: { where: { active: true } } } } } } } });
    for (const v of visits) {
      await this.prisma.visit.update({ where: { id: v.id }, data: { status: 'COMPLETED' } });
      const recipients: { email: string; name: string; audience: 'GUEST' | 'PARTNER'; partnerId?: string; guestId?: string }[] = [
        ...v.guests.map((g) => ({ email: g.email, name: g.name, audience: 'GUEST' as const, guestId: g.id })),
        ...[...new Map(v.agendaItems.map((i) => [i.partner!.id, i.partner!])).values()].flatMap((p) => p.contacts.map((c) => ({ email: c.email, name: c.name, audience: 'PARTNER' as const, partnerId: p.id }))),
      ];
      for (const r of recipients) {
        // Reuse a valid link when one exists; otherwise issue a fresh one for feedback.
        const existing = await this.prisma.visitAccessLink.findFirst({ where: { visitId: v.id, audience: r.audience, revokedAt: null, expiresAt: { gt: now }, ...(r.partnerId ? { partnerOrganizationId: r.partnerId } : { visitGuestId: r.guestId }) } });
        let url = `${config().WEB_ORIGIN}/visits`; // fallback, replaced below
        if (!existing) {
          const token = newToken();
          await this.prisma.visitAccessLink.create({ data: { visitId: v.id, audience: r.audience, partnerOrganizationId: r.partnerId, visitGuestId: r.guestId, tokenHash: hashToken(token), expiresAt: addDays(now, 30), createdByUserId: v.leadCoordinatorUserId } });
          url = `${config().WEB_ORIGIN}/l/${token}`;
        } else url = 'the personal link you received earlier';
        await this.mail.send({ key: `feedback-request:${v.id}:${r.email}`, type: 'visit.feedback_request', to: r.email, subject: `How did it go? Feedback on ${v.title}`,
          text: `Hello ${r.name},\n\nThank you for taking part in "${v.title}". Please rate the meetings and tell us about any follow-up: ${url}\n` });
      }
    }
    return visits.length;
  }

  async expireInvitations(now: Date) {
    const r = await this.prisma.startupMeetingInvitation.updateMany({ where: { status: 'PENDING', expiresAt: { lt: now } }, data: { status: 'EXPIRED' } });
    return r.count;
  }

  /** Delete or anonymize visit personal data 24 months after closing (MVP.md retention decision). */
  async retention(now: Date) {
    const cutoff = new Date(now); cutoff.setMonth(cutoff.getMonth() - RETENTION_MONTHS);
    const old = await this.prisma.visit.findMany({ where: { closedAt: { lt: cutoff }, anonymizedAt: null }, select: { id: true } });
    for (const v of old) {
      await this.prisma.$transaction([
        this.prisma.visitGuest.updateMany({ where: { visitId: v.id }, data: { name: 'Anonymized guest', email: 'anonymized@invalid', phone: null, publicProfileUrl: null, role: null } }),
        this.prisma.visitDocument.updateMany({ where: { visitId: v.id }, data: { deletedAt: now } }),
        this.prisma.visitFeedback.updateMany({ where: { visitId: v.id }, data: { comments: null, followUpNotes: null } }),
        this.prisma.visitAccessLink.updateMany({ where: { visitId: v.id, revokedAt: null }, data: { revokedAt: now } }),
        this.prisma.visit.update({ where: { id: v.id }, data: { anonymizedAt: now, purpose: null, coordinatorSummary: null } }),
      ]);
    }
    return old.length;
  }
}
