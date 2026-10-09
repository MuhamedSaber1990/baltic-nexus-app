import { Body, Controller, Get, Module, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireAdmin, type AuthUser } from '../common/auth.js';
import { AuditService } from '../common/audit.service.js';
import { ConnectionPolicy, ConnectionsController, SafetyController } from './connections.js';
import { ChatNotifier, MessagesController } from './messages.js';

/** Admins review reported users. */
@Controller('admin/user-reports')
@UseGuards(RequireAdmin)
export class AdminUserReportsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get()
  async list(@Query('status') status = 'OPEN') {
    const reports = await this.prisma.userReport.findMany({ where: { status: status === 'ALL' ? undefined : 'OPEN' }, orderBy: { createdAt: 'desc' }, take: 200 });
    const ids = [...new Set(reports.flatMap((r) => [r.reporterId, r.targetUserId]))];
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true, email: true, status: true } })).map((x) => [x.id, x]));
    const msgs = new Map((await this.prisma.message.findMany({ where: { id: { in: reports.flatMap((r) => (r.messageId ? [r.messageId] : [])) } }, select: { id: true, body: true, senderId: true } })).map((m) => [m.id, m]));
    return reports.map((r) => ({ ...r, reporter: users.get(r.reporterId), target: users.get(r.targetUserId),
      // Only a message the reported person sent is shown to admins.
      message: r.messageId && msgs.get(r.messageId)?.senderId === r.targetUserId ? msgs.get(r.messageId)!.body : null }));
  }

  @Post(':id/resolve')
  async resolve(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ outcome: z.enum(['RESOLVED', 'DISMISSED']) }))) b: { outcome: 'RESOLVED' | 'DISMISSED' }) {
    const r = await this.prisma.userReport.updateMany({ where: { id, status: 'OPEN' }, data: { status: b.outcome, resolvedAt: new Date() } });
    if (!r.count) throw new NotFoundException();
    await this.audit.record(`user:${u.id}`, 'user_report.resolve', 'UserReport', id, { outcome: b.outcome });
    return { ok: true };
  }
}

@Module({ controllers: [ConnectionsController, SafetyController, MessagesController, AdminUserReportsController], providers: [ConnectionPolicy, ChatNotifier], exports: [ConnectionPolicy] })
export class NetworkModule {}
