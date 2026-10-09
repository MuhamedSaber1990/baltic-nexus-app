import { Controller, Get, Global, Injectable, Module, Post, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { RealtimeService } from './realtime.js';

/** In-app notifications, pushed to open tabs as they happen. */
@Injectable()
export class NotificationService {
  constructor(private readonly prisma: PrismaService, private readonly realtime: RealtimeService) {}
  async notify(userId: string, type: string, title: string, opts: { body?: string; link?: string } = {}) {
    const n = await this.prisma.notification.create({ data: { userId, type, title, body: opts.body, link: opts.link } });
    this.realtime.publish(userId, { type: 'notification', id: n.id, title, link: opts.link ?? null });
    return n;
  }
}

@Controller('notifications')
@UseGuards(RequireUser)
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.prisma.notification.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  @Post('read-all')
  async readAll(@CurrentUser() u: AuthUser) {
    await this.prisma.notification.updateMany({ where: { userId: u.id, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }
}

@Global()
@Module({ providers: [NotificationService], controllers: [NotificationsController], exports: [NotificationService] })
export class NotificationsModule {}
