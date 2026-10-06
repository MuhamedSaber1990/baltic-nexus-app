import { Controller, Get, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { hashToken } from '../common/tokens.js';
import { VisitsService } from './visits.service.js';
import { Limit } from '../common/rate-limit.js';

const decision = new ZodPipe(z.enum(['accept', 'decline']));

async function invitationView(prisma: PrismaService, id: string) {
  const inv = await prisma.startupMeetingInvitation.findUniqueOrThrow({ where: { id }, include: { agendaItem: true, visit: { include: { guests: { select: { name: true, organization: true, role: true } } } } } });
  return { id: inv.id, status: inv.status, expiresAt: inv.expiresAt, note: inv.note, company: inv.inviteeCompanyName, startsAt: inv.agendaItem.startsAt, endsAt: inv.agendaItem.endsAt,
    location: inv.agendaItem.location, visit: { title: inv.visit.title, startDate: inv.visit.startDate, endDate: inv.visit.endDate, guests: inv.visit.guests } };
}

/** Startup owners answer visit meeting invitations for their own startups. */
@Controller('startup-invitations')
@UseGuards(RequireUser)
export class StartupInvitationsController {
  constructor(private readonly prisma: PrismaService, private readonly visits: VisitsService) {}

  @Get()
  async mine(@CurrentUser() u: AuthUser) {
    const invs = await this.prisma.startupMeetingInvitation.findMany({ where: { startup: { ownerUserId: u.id } }, orderBy: { createdAt: 'desc' }, select: { id: true, startup: { select: { companyName: true } } } });
    return Promise.all(invs.map(async (i) => ({ ...(await invitationView(this.prisma, i.id)), startup: i.startup?.companyName })));
  }

  @Post(':id/:decision')
  async answer(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('decision', decision) d: 'accept' | 'decline') {
    const inv = await this.prisma.startupMeetingInvitation.findFirst({ where: { id, startup: { ownerUserId: u.id } } });
    if (!inv) throw new NotFoundException();
    await this.visits.answerInvitation(id, d === 'accept', `user:${u.id}`);
    return invitationView(this.prisma, id);
  }
}

/** Off-platform startups answer through their personal invitation link. */
@Controller('invite/:token')
@Limit.tokenLink()
export class InviteLinkController {
  constructor(private readonly prisma: PrismaService, private readonly visits: VisitsService) {}

  private async find(token: string) {
    const inv = await this.prisma.startupMeetingInvitation.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!inv) throw new NotFoundException('This invitation link is not valid.');
    return inv;
  }
  @Get() async view(@Param('token') token: string) { return invitationView(this.prisma, (await this.find(token)).id); }
  @Post(':decision') async answer(@Param('token') token: string, @Param('decision', decision) d: 'accept' | 'decline') {
    const inv = await this.find(token);
    await this.visits.answerInvitation(inv.id, d === 'accept', `invitee:${inv.id}`);
    return invitationView(this.prisma, inv.id);
  }
}
