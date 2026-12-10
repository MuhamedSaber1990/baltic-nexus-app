import { Controller, Get, Global, Injectable, Logger, Module, OnApplicationBootstrap, OnModuleInit, UseGuards } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { config } from '../config.js';
import { RequireAdmin } from '../common/auth.js';

export interface OutgoingEmail {
  key: string; // idempotency key: the same key never sends twice
  type: string;
  to: string;
  subject: string;
  text: string;
  relatedType?: string;
  relatedId?: string;
  /** 'high' goes ahead of other queued mail (sign-in codes). */
  priority?: 'high';
}

/** Email types whose text is a secret and is wiped from the outbox once delivered. */
const REDACT_AFTER_SEND = new Set(['auth.code']);

/**
 * Sending budget per rolling 24 hours (Gmail caps a normal account at about 500). Sign-in codes and alerts may
 * use all of it; everyday mail stops at 90% and bulk mail (digests, feedback asks, chat reminders) at 60%,
 * so people can always sign in. Held mail waits and is retried hourly.
 */
const CRITICAL = new Set(['auth.code', 'ops.alert']);
const BULK = new Set(['events.digest', 'feedback.request', 'chat.unread']);
export function budgetShare(type: string) { return CRITICAL.has(type) ? 1 : BULK.has(type) ? 0.6 : 0.9; }
/** Bulk mail that waited this long is out of date and is dropped instead of sent. */
const BULK_STALE_MS = 48 * 3600_000;
/** Addresses of sample accounts (see seed-showcase.ts). They can never receive email. */
const SAMPLE_RECIPIENT = '@sample.balticnexus.invalid';

/** Email outbox: rows in PostgreSQL, delivery by a retried job. Uses Mailpit (SMTP) or logs when SMTP_HOST is empty. */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly log = new Logger('Mail');
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService) {}

  onModuleInit() {
    this.queue.register('mail.send', (d: { id: string }) => this.deliver(d.id));
    this.queue.register('mail.sweep', () => this.sweep());
  }

  /** Outbox safety net: re-queue emails that were never delivered (e.g. Redis was down when they were created). */
  async sweep() {
    const stale = await this.prisma.emailNotification.findMany({ where: { status: { in: ['PENDING', 'FAILED'] }, attempts: { lt: 5 }, createdAt: { lt: new Date(Date.now() - 60_000) },
      OR: [{ notBefore: null }, { notBefore: { lte: new Date() } }] }, take: 100 });
    for (const m of stale) await this.enqueue(m.id);
    return stale.length;
  }

  private async enqueue(id: string, priority?: 'high') {
    try { await this.queue.add('mail.send', { id }, { jobId: `mail-${id}-${Math.floor(Date.now() / 300_000)}`, ...(priority ? { priority: 1 } : {}) }); }
    catch (e) { this.log.warn(`Could not queue email ${id}; the outbox sweep will retry: ${String(e)}`); }
  }

  async send(m: OutgoingEmail) {
    const existing = await this.prisma.emailNotification.findUnique({ where: { idempotencyKey: m.key } });
    if (existing) return existing;
    const row = await this.prisma.emailNotification.create({ data: {
      idempotencyKey: m.key, type: m.type, recipient: m.to, subject: m.subject, bodyText: m.text, relatedType: m.relatedType, relatedId: m.relatedId,
    } });
    await this.enqueue(row.id, m.priority);
    return row;
  }

  /** Best-effort alert to the configured admins, at most once per key per day. */
  async alertAdmins(key: string, subject: string, text: string) {
    const day = new Date().toISOString().slice(0, 10);
    for (const to of config().ADMIN_EMAILS) {
      await this.send({ key: `ops:${key}:${day}:${to}`, type: 'ops.alert', to, subject: `[Baltic Nexus] ${subject}`, text });
    }
    this.log.error(`ALERT ${subject}: ${text.split('\n')[0]}`);
  }

  /** Emails sent in the last 24 hours, the budget and how many are waiting for it. */
  async usage() {
    const [sent24h, waiting] = await Promise.all([
      this.prisma.emailNotification.count({ where: { status: 'SENT', sentAt: { gte: new Date(Date.now() - 24 * 3600_000) } } }),
      this.prisma.emailNotification.count({ where: { status: 'PENDING', notBefore: { gt: new Date() } } }),
    ]);
    return { sent24h, budget: config().MAIL_DAILY_BUDGET, waiting };
  }

  /** Holds an email back when its share of the daily budget is used up. Returns true when it was held. */
  private async heldByBudget(row: { id: string; type: string; createdAt: Date }) {
    const { sent24h, budget } = await this.usage();
    if (sent24h < Math.floor(budget * budgetShare(row.type))) return false;
    if (BULK.has(row.type) && Date.now() - row.createdAt.getTime() > BULK_STALE_MS) {
      await this.prisma.emailNotification.update({ where: { id: row.id }, data: { status: 'FAILED', attempts: 5, lastError: 'Dropped: waited over 48 hours for the daily email budget' } });
      return true;
    }
    await this.prisma.emailNotification.update({ where: { id: row.id }, data: { notBefore: new Date(Date.now() + 3600_000) } });
    this.log.warn(`Email budget: ${sent24h}/${budget} sent in 24 h; holding ${row.type} for an hour`);
    await this.alertAdmins('mail-budget', 'Daily email budget reached',
      `${sent24h} of ${budget} emails were sent in the last 24 hours, so less urgent emails are waiting. Sign-in codes still go out.\n\nSee Admin > Email outbox. To raise the limit, set MAIL_DAILY_BUDGET (Gmail allows about 500 a day).`);
    return true;
  }

  async deliver(id: string) {
    const row = await this.prisma.emailNotification.findUnique({ where: { id } });
    if (!row || row.status === 'SENT') return;
    if (row.notBefore && row.notBefore > new Date()) return;
    // Sample accounts have addresses that do not exist, so nothing is sent to them and no retry or alert follows.
    if (row.recipient.toLowerCase().endsWith(SAMPLE_RECIPIENT)) {
      await this.prisma.emailNotification.update({ where: { id }, data: { status: 'FAILED', attempts: 5, lastError: 'Not sent: sample account without a real address' } });
      return;
    }
    if (await this.heldByBudget(row)) return;
    const c = config();
    try {
      if (c.SMTP_HOST) {
        const t = nodemailer.createTransport({ host: c.SMTP_HOST, port: c.SMTP_PORT, secure: c.SMTP_SECURE,
          ...(c.SMTP_USER ? { auth: { user: c.SMTP_USER, pass: c.SMTP_PASS } } : {}) });
        await t.sendMail({ from: c.MAIL_FROM, to: row.recipient, subject: row.subject, text: row.bodyText });
      } else {
        this.log.log(`[mail:log] to=${row.recipient} subject="${row.subject}"`);
      }
      await this.prisma.emailNotification.update({ where: { id }, data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 },
        ...(REDACT_AFTER_SEND.has(row.type) ? { bodyText: '[removed after sending]', subject: 'Baltic Nexus code' } : {}) } });
    } catch (e) {
      const failed = await this.prisma.emailNotification.update({ where: { id }, data: { status: 'FAILED', attempts: { increment: 1 }, lastError: String(e).slice(0, 500) } });
      // After the last retry, tell the admins (unless the failing email is itself an alert).
      if (failed.attempts >= 5 && failed.type !== 'ops.alert') {
        await this.alertAdmins(`mail-failed-${failed.type}`, 'An email could not be delivered',
          `Type: ${failed.type}\nRecipient: ${failed.recipient}\nError: ${failed.lastError}\n\nCheck the SMTP settings and Admin > Email outbox.`);
      }
      throw e;
    }
  }
}

/** The admin outbox: recent emails, delivery state and the budget. Email text is shown only in demo mode. */
@Controller('admin/mail')
@UseGuards(RequireAdmin)
export class AdminMailController {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService) {}
  @Get()
  async list() {
    const rows = await this.prisma.emailNotification.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    const demo = config().DEMO_MODE;
    return { ...(await this.mail.usage()), emails: rows.map(({ bodyText, ...r }) => ({ ...r, ...(demo ? { bodyText } : {}) })) };
  }
}

@Global()
@Module({ controllers: [AdminMailController], providers: [MailService], exports: [MailService] })
export class MailModule implements OnApplicationBootstrap {
  constructor(private readonly queue: QueueService) {}
  async onApplicationBootstrap() { await this.queue.every('mail-sweep', 'mail.sweep', config().MAIL_SWEEP_MINUTES * 60_000); }
}
