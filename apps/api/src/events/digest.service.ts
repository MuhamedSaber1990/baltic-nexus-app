import { Injectable, OnModuleInit } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { getISOWeek, getISOWeekYear } from 'date-fns';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { MailService } from '../mail/mail.service.js';
import { matchEvents } from './events.controller.js';
import { config } from '../config.js';

/** Weekly digest: once per ISO week per opted-in user (idempotency key prevents duplicates). */
@Injectable()
export class DigestService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService, private readonly mail: MailService) {}
  onModuleInit() { this.queue.register('events.digest', () => this.run()); }

  async run(now = new Date()) {
    const week = `${getISOWeekYear(now)}-W${getISOWeek(now)}`;
    const users = await this.prisma.eventInterestProfile.findMany({ where: { digestFrequency: 'WEEKLY' }, include: { user: true } });
    let sent = 0;
    for (const p of users) {
      const matches = (await matchEvents(this.prisma, p, 14)).slice(0, 10);
      if (!matches.length) continue;
      const lines = matches.map((m) => `- ${formatInTimeZone(m.startsAt, 'Europe/Vilnius', 'EEE d MMM HH:mm')} · ${m.title} (${m.city})\n  ${config().WEB_ORIGIN}/events/${m.id}`);
      await this.mail.send({ key: `digest:${p.userId}:${week}`, type: 'events.digest', to: p.user.email,
        subject: `Your Baltic events for the next two weeks (${matches.length})`,
        text: `Hello ${p.user.displayName},\n\nEvents that match your interests:\n\n${lines.join('\n')}\n\nChange your interests or unsubscribe: ${config().WEB_ORIGIN}/events/for-you\n` });
      await this.prisma.eventInterestProfile.update({ where: { userId: p.userId }, data: { digestLastSentAt: now } });
      sent++;
    }
    return { sent, week };
  }
}
