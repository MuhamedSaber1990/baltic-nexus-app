import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, OnApplicationBootstrap, OnModuleInit, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireAdmin, RequireUser, type AuthUser } from '../common/auth.js';
import { Limit } from '../common/rate-limit.js';
import { hashToken, newToken } from '../common/tokens.js';
import { addDays } from '../common/time.js';
import { MailService } from '../mail/mail.service.js';
import { QueueService } from '../queue/queue.service.js';
import { NotificationService } from '../network/notifications.js';
import { EventsModule } from '../events/events.module.js';
import { EventPlatformService } from '../events/platform.service.js';
import { config } from '../config.js';
import { tr } from '../common/i18n.js';
import type { FeedbackRequest, Prisma } from '../generated/prisma/client.js';

const ANSWER_DAYS = 30;
/** How far back the job looks, so a missed run still catches up but old events are never asked about. */
const LOOKBACK_DAYS = 7;
/** Organizers see totals and comments only once this many people answered, so single answers can't be traced. */
export const MIN_ANSWERS_FOR_ORGANIZER = 3;
const eventEnd = (e: { startsAt: Date; endsAt: Date | null }) => e.endsAt ?? new Date(e.startsAt.getTime() + 3 * 3600_000);

const answer = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
  shareWithOrganizer: z.boolean().default(true),
  usefulContacts: z.number().int().min(0).max(1000).optional(),
  outcome: z.enum(['NONE', 'FOLLOW_UP_MEETING', 'PARTNERSHIP', 'INVESTMENT_TALKS', 'HIRING', 'OTHER']).optional(),
});
type Answer = z.infer<typeof answer>;

type WithSubject = FeedbackRequest & {
  event: { id: string; title: string; startsAt: Date; venueName: string | null } | null;
  meeting: { id: string; startsAt: Date; organizerId: string; organizer: { displayName: string }; invitee: { displayName: string } } | null;
};
const SUBJECT = {
  event: { select: { id: true, title: true, startsAt: true, venueName: true } },
  meeting: { select: { id: true, startsAt: true, organizerId: true, organizer: { select: { displayName: true } }, invitee: { select: { displayName: true } } } },
} satisfies Prisma.FeedbackRequestInclude;

/** What the person answering sees: the subject and their own answer, never anyone else's. */
function present(r: WithSubject) {
  const other = r.meeting ? (r.meeting.organizerId === r.userId ? r.meeting.invitee : r.meeting.organizer).displayName : null;
  return {
    id: r.id, kind: r.kind, expiresAt: r.expiresAt, respondedAt: r.respondedAt, expired: r.expiresAt < new Date(),
    subject: r.event ? { title: r.event.title, startsAt: r.event.startsAt, venueName: r.event.venueName } : { title: `Meeting with ${other}`, startsAt: r.meeting!.startsAt, venueName: null },
    answer: r.respondedAt ? { rating: r.rating, comment: r.comment, shareWithOrganizer: r.shareWithOrganizer, usefulContacts: r.usefulContacts, outcome: r.outcome } : null,
  };
}

@Injectable()
export class FeedbackService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly queue: QueueService, private readonly notify: NotificationService) {}

  onModuleInit() { this.queue.register('feedback.request', () => this.requestDue()); }

  /**
   * Asks for feedback once an event (1 hour after it ends) or an accepted meeting (30 minutes after) is over.
   * Each event and meeting is claimed with a conditional update first, so overlapping runs never send twice.
   */
  async requestDue(now = new Date()) {
    let sent = 0;
    const since = addDays(now, -LOOKBACK_DAYS);
    const events = await this.prisma.event.findMany({ where: { status: 'PUBLISHED', cancelledAt: null, mergedIntoId: null, feedbackRequestedAt: null,
      startsAt: { gte: addDays(since, -1), lte: now } }, select: { id: true, title: true, startsAt: true, endsAt: true } });
    for (const e of events) {
      const end = eventEnd(e);
      if (end > new Date(now.getTime() - 3600_000) || end < since) continue;
      const claimed = await this.prisma.event.updateMany({ where: { id: e.id, feedbackRequestedAt: null }, data: { feedbackRequestedAt: now } });
      if (!claimed.count) continue;
      // People who checked in, or, at events without check-in, everyone who registered or said they'd go.
      const all = await this.prisma.eventAttendance.findMany({ where: { eventId: e.id, status: { in: ['CHECKED_IN', 'REGISTERED', 'GOING'] }, user: { status: 'ACTIVE' } }, select: { userId: true, status: true } });
      const checkedIn = all.filter((a) => a.status === 'CHECKED_IN');
      const who = (checkedIn.length ? checkedIn : all).map((a) => a.userId);
      sent += await this.create('EVENT', who, { eventId: e.id }, e.title, now);
    }
    const meetings = await this.prisma.meeting.findMany({ where: { status: 'ACCEPTED', feedbackRequestedAt: null, endsAt: { gte: since, lte: new Date(now.getTime() - 30 * 60_000) } },
      include: { organizer: { select: { id: true, displayName: true, status: true } }, invitee: { select: { id: true, displayName: true, status: true } } } });
    for (const m of meetings) {
      const claimed = await this.prisma.meeting.updateMany({ where: { id: m.id, feedbackRequestedAt: null }, data: { feedbackRequestedAt: now } });
      if (!claimed.count) continue;
      for (const [me, other] of [[m.organizer, m.invitee], [m.invitee, m.organizer]] as const) {
        if (me.status === 'ACTIVE') sent += await this.create('MEETING', [me.id], { meetingId: m.id }, other.displayName, now);
      }
    }
    return sent;
  }

  /** `what` is the event title, or for a meeting the other person's name. */
  private async create(kind: 'EVENT' | 'MEETING', userIds: string[], subject: { eventId?: string; meetingId?: string }, what: string, now: Date) {
    if (!userIds.length) return 0;
    const tokens = new Map(userIds.map((id) => [id, newToken()]));
    const rows = await this.prisma.feedbackRequest.createManyAndReturn({ skipDuplicates: true, select: { id: true, userId: true },
      data: userIds.map((userId) => ({ kind, userId, ...subject, tokenHash: hashToken(tokens.get(userId)!), expiresAt: addDays(now, ANSWER_DAYS) })) });
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, email: true, displayName: true, locale: true } })).map((u) => [u.id, u]));
    for (const r of rows) {
      const u = users.get(r.userId)!;
      const ev = kind === 'EVENT';
      const title = tr(u.locale, ev
        ? { en: `How was ${what}?`, lt: `Kaip jums patiko renginys „${what}“?` }
        : { en: `How did your meeting with ${what} go?`, lt: `Kaip pavyko susitikimas su ${what}?` });
      const link = `${config().WEB_ORIGIN}/feedback/t/${tokens.get(u.id)}`;
      await this.notify.notify(u.id, 'feedback.request', title, { link: '/feedback' });
      await this.mail.send({ key: `feedback:${r.id}`, type: 'feedback.request', to: u.email, subject: title,
        text: tr(u.locale, {
          en: `Hello ${u.displayName},\n\n${ev ? `Thanks for coming to ${what}.` : `We hope your meeting with ${what} was useful.`} Two quick questions, under a minute: ${link}\n\n`
            + `${ev ? 'Organizers see only totals and unsigned comments, never your name.' : 'The other person never sees your answer.'} The link works for ${ANSWER_DAYS} days.\n`,
          lt: `Sveiki, ${u.displayName},\n\n${ev ? `Dėkojame, kad dalyvavote renginyje „${what}“.` : `Tikimės, kad susitikimas su ${what} buvo naudingas.`} Du trumpi klausimai, užtruksite mažiau nei minutę: ${link}\n\n`
            + `${ev ? 'Organizatoriai mato tik bendrus rezultatus ir nepasirašytus komentarus, bet niekada – jūsų vardo.' : 'Kitas asmuo niekada nemato jūsų atsakymo.'} Nuoroda galioja ${ANSWER_DAYS} d.\n` }) });
    }
    return rows.length;
  }

  byToken(token: string) {
    return this.prisma.feedbackRequest.findUnique({ where: { tokenHash: hashToken(token) }, include: SUBJECT });
  }

  /** Saves (or changes) an answer until the request expires. */
  async answer(r: FeedbackRequest | null, a: Answer) {
    if (!r) throw new NotFoundException('This feedback link is not valid.');
    if (r.expiresAt < new Date()) throw new BadRequestException('This feedback request has expired.');
    await this.prisma.feedbackRequest.update({ where: { id: r.id }, data: {
      rating: a.rating, comment: a.comment || null, respondedAt: new Date(),
      ...(r.kind === 'EVENT' ? { shareWithOrganizer: a.shareWithOrganizer, usefulContacts: a.usefulContacts ?? null } : { outcome: a.outcome ?? null }),
    } });
    return { ok: true };
  }

  /** Totals for one event. Organizers get them, and unsigned comments, only once enough people answered; admins always. */
  async eventSummary(eventId: string, audience: 'organizer' | 'admin') {
    const rows = await this.prisma.feedbackRequest.findMany({ where: { eventId }, select: { respondedAt: true, rating: true, usefulContacts: true, comment: true, shareWithOrganizer: true } });
    const done = rows.filter((r) => r.respondedAt);
    const enough = audience === 'admin' ? done.length > 0 : done.length >= MIN_ANSWERS_FOR_ORGANIZER;
    const avg = (xs: number[]) => xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null;
    return {
      requested: rows.length, answered: done.length, enough, minAnswers: MIN_ANSWERS_FOR_ORGANIZER,
      averageRating: enough ? avg(done.map((r) => r.rating!)) : null,
      ratings: enough ? [1, 2, 3, 4, 5].map((n) => done.filter((r) => r.rating === n).length) : null,
      averageUsefulContacts: enough ? avg(done.filter((r) => r.usefulContacts != null).map((r) => r.usefulContacts!)) : null,
      // Shuffled so the order can't be matched to when people left.
      comments: enough && audience === 'organizer' ? done.filter((r) => r.comment && r.shareWithOrganizer).map((r) => r.comment!).sort(() => Math.random() - 0.5) : [],
    };
  }
}

/** Answering from the emailed link, without signing in. */
@Controller('feedback/t/:token')
export class FeedbackLinkController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  @Limit.tokenLink()
  async get(@Param('token') token: string) {
    const r = await this.feedback.byToken(token);
    if (!r) throw new NotFoundException('This feedback link is not valid.');
    return present(r);
  }

  @Post()
  @Limit.tokenLink()
  async post(@Param('token') token: string, @Body(new ZodPipe(answer)) b: Answer) { return this.feedback.answer(await this.feedback.byToken(token), b); }
}

/** The signed-in person's feedback requests, for the dashboard and /feedback. */
@Controller('me/feedback')
@UseGuards(RequireUser)
export class MyFeedbackController {
  constructor(private readonly prisma: PrismaService, private readonly feedback: FeedbackService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.feedbackRequest.findMany({ where: { userId: u.id, createdAt: { gte: addDays(new Date(), -90) } }, include: SUBJECT, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map(present);
  }

  @Post(':id')
  async post(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(answer)) b: Answer) {
    const r = await this.prisma.feedbackRequest.findUnique({ where: { id } });
    return this.feedback.answer(r && r.userId === u.id ? r : null, b);
  }
}

/** What the organizers of a native event may see. */
@Controller('events/:id/feedback')
@UseGuards(RequireUser)
export class EventFeedbackController {
  constructor(private readonly feedback: FeedbackService, private readonly platform: EventPlatformService) {}

  @Get()
  async get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const e = await this.platform.requireOrganizer(u, id);
    return { feedbackRequestedAt: e.feedbackRequestedAt, ...(await this.feedback.eventSummary(id, 'organizer')) };
  }
}

/** Admins read every answer with who gave it, to understand how events and meetings go. */
@Controller('admin/feedback')
@UseGuards(RequireAdmin)
export class AdminFeedbackController {
  constructor(private readonly prisma: PrismaService, private readonly feedback: FeedbackService) {}

  @Get()
  async list(@Query('kind') kind?: string) {
    const k = kind === 'MEETING' ? 'MEETING' as const : kind === 'EVENT' ? 'EVENT' as const : undefined;
    const [answers, events] = await Promise.all([
      this.prisma.feedbackRequest.findMany({ where: { respondedAt: { not: null }, ...(k ? { kind: k } : {}) }, orderBy: { respondedAt: 'desc' }, take: 200,
        include: { ...SUBJECT, user: { select: { id: true, displayName: true, accountType: true } } } }),
      this.prisma.event.findMany({ where: { feedbackRequestedAt: { not: null, gte: addDays(new Date(), -180) } }, orderBy: { startsAt: 'desc' }, take: 50, select: { id: true, title: true, startsAt: true, origin: true } }),
    ]);
    const summaries = await Promise.all(events.map(async (e) => ({ ...e, ...(await this.feedback.eventSummary(e.id, 'admin')) })));
    return {
      answers: answers.map((r) => ({ ...present(r), user: r.user })),
      events: summaries.filter((s) => s.requested > 0),
    };
  }
}

@Module({ imports: [EventsModule], controllers: [FeedbackLinkController, MyFeedbackController, EventFeedbackController, AdminFeedbackController], providers: [FeedbackService], exports: [FeedbackService] })
export class FeedbackModule implements OnApplicationBootstrap {
  constructor(private readonly queue: QueueService) {}
  async onApplicationBootstrap() { await this.queue.every('feedback-request', 'feedback.request', 3600_000); }
}
