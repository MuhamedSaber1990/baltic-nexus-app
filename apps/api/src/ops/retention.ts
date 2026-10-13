import { Injectable, Logger, Module, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { addDays, vilniusDate } from '../common/time.js';

/**
 * How long data is kept, as stated in the privacy notice. Change both together.
 * Personal content people create (profiles, messages, ideas) stays until they delete it or their account.
 */
export const RETENTION = {
  signInCodesHours: 24,
  aiOpinionsDays: 90,
  emailTextDays: 30,
  emailLogDays: 180,
  unansweredFeedbackDaysAfterExpiry: 30,
  feedbackCommentsDays: 730,
  readNotificationsDays: 90,
  notificationsDays: 365,
  requestCountersDays: 7,
  auditDays: 730,
  unansweredSurveysDaysAfterExpiry: 30,
  assistantConversationsDays: 90,
  resolvedSupportTicketsDays: 365,
} as const;

/** Runs once a day and deletes or blanks what is past its retention period. Every step is idempotent. */
@Injectable()
export class RetentionService implements OnModuleInit {
  private readonly log = new Logger('Retention');
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService) {}

  onModuleInit() { this.queue.register('ops.retention', () => this.run()); }

  async run(now = new Date()) {
    const days = (n: number) => addDays(now, -n);
    const r = RETENTION;
    const [codes, sessions, ai, emailText, emailLog, feedbackOpen, feedbackComments, readNotes, oldNotes, counters, audit, surveys, chats, tickets] = await this.prisma.$transaction([
      this.prisma.otpCode.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - r.signInCodesHours * 3600_000) } } }),
      this.prisma.session.deleteMany({ where: { expiresAt: { lt: now } } }),
      this.prisma.aiOpinion.deleteMany({ where: { createdAt: { lt: days(r.aiOpinionsDays) } } }),
      this.prisma.emailNotification.updateMany({ where: { createdAt: { lt: days(r.emailTextDays) }, status: { not: 'PENDING' }, NOT: { bodyText: { startsWith: '[removed' } } },
        data: { bodyText: '[removed after 30 days]' } }),
      this.prisma.emailNotification.deleteMany({ where: { createdAt: { lt: days(r.emailLogDays) }, status: { not: 'PENDING' } } }),
      this.prisma.feedbackRequest.deleteMany({ where: { respondedAt: null, expiresAt: { lt: days(r.unansweredFeedbackDaysAfterExpiry) } } }),
      this.prisma.feedbackRequest.updateMany({ where: { respondedAt: { lt: days(r.feedbackCommentsDays) }, comment: { not: null } }, data: { comment: null } }),
      this.prisma.notification.deleteMany({ where: { readAt: { not: null }, createdAt: { lt: days(r.readNotificationsDays) } } }),
      this.prisma.notification.deleteMany({ where: { createdAt: { lt: days(r.notificationsDays) } } }),
      this.prisma.contactRequestDay.deleteMany({ where: { localDate: { lt: vilniusDate(days(r.requestCountersDays)) } } }),
      this.prisma.auditEvent.deleteMany({ where: { createdAt: { lt: days(r.auditDays) } } }),
      this.prisma.visitSurvey.deleteMany({ where: { respondedAt: null, expiresAt: { lt: days(r.unansweredSurveysDaysAfterExpiry) } } }),
      this.prisma.chatConversation.deleteMany({ where: { lastMessageAt: { lt: days(r.assistantConversationsDays) } } }),
      this.prisma.supportTicket.deleteMany({ where: { status: 'RESOLVED', resolvedAt: { lt: days(r.resolvedSupportTicketsDays) } } }),
    ]);
    const counts = { codes: codes.count, sessions: sessions.count, ai: ai.count, emailText: emailText.count, emailLog: emailLog.count, feedbackOpen: feedbackOpen.count,
      feedbackComments: feedbackComments.count, readNotes: readNotes.count, oldNotes: oldNotes.count, counters: counters.count, audit: audit.count, surveys: surveys.count, chats: chats.count, tickets: tickets.count };
    this.log.log(`Retention: ${Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ') || 'nothing due'}`);
    return counts;
  }
}

@Module({ providers: [RetentionService], exports: [RetentionService] })
export class OpsModule implements OnApplicationBootstrap {
  constructor(private readonly queue: QueueService) {}
  async onApplicationBootstrap() { await this.queue.every('ops-retention', 'ops.retention', 24 * 3600_000); }
}
