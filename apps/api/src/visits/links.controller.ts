import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { VisitAccess } from './visits.access.js';
import { VisitsService } from './visits.service.js';
import { formatInTimeZone } from 'date-fns-tz';
import { Limit } from '../common/rate-limit.js';

const propose = z.object({ startsAt: z.coerce.date(), endsAt: z.coerce.date(), message: z.string().max(600).optional() });
const fb = z.object({ agendaItemId: z.string().nullable().optional(), rating: z.number().int().min(1).max(5).optional(), comments: z.string().max(2000).optional(),
  followUpNeeded: z.boolean().optional(), followUpNotes: z.string().max(1000).optional() });
const hm = (d: Date) => formatInTimeZone(d, 'Europe/Vilnius', 'EEE d MMM HH:mm');

/** Partner and guest access by personal link. No account; the token is the only credential, so every action re-checks its scope. */
@Controller('link/:token')
@Limit.tokenLink()
export class LinksController {
  constructor(private readonly prisma: PrismaService, private readonly access: VisitAccess, private readonly visits: VisitsService) {}

  @Get()
  async view(@Param('token') token: string) { return this.visits.linkView(await this.access.link(token)); }

  @Post('items/:itemId/confirm')
  async confirm(@Param('token') token: string, @Param('itemId') itemId: string) {
    const l = await this.access.link(token);
    const it = await this.visits.partnerItem(l, itemId);
    await this.prisma.visitAgendaItem.update({ where: { id: it.id }, data: { status: 'CONFIRMED' } });
    await this.visits.history(l.visitId, `link:${l.id}`, 'partner.confirmed', { partner: l.partner?.name, item: it.title });
    await this.visits.notifyCoordinator(l.visitId, `confirm:${it.id}:${Date.now()}`, `${l.partner?.name} confirmed`, `${l.partner?.name} confirmed "${it.title}" (${hm(it.startsAt)}).`);
    return this.visits.linkView(l);
  }

  @Post('items/:itemId/decline')
  async decline(@Param('token') token: string, @Param('itemId') itemId: string, @Body(new ZodPipe(z.object({ message: z.string().max(600).optional() }))) b: { message?: string }) {
    const l = await this.access.link(token);
    const it = await this.visits.partnerItem(l, itemId);
    await this.prisma.visitAgendaItem.update({ where: { id: it.id }, data: { status: 'DECLINED' } });
    await this.visits.history(l.visitId, `link:${l.id}`, 'partner.declined', { partner: l.partner?.name, item: it.title, message: b.message });
    await this.visits.notifyCoordinator(l.visitId, `decline:${it.id}:${Date.now()}`, `${l.partner?.name} declined`, `${l.partner?.name} declined "${it.title}".${b.message ? `\nMessage: ${b.message}` : ''}`);
    return this.visits.linkView(l);
  }

  @Post('items/:itemId/propose')
  async propose(@Param('token') token: string, @Param('itemId') itemId: string, @Body(new ZodPipe(propose)) b: z.infer<typeof propose>) {
    const l = await this.access.link(token);
    const it = await this.visits.partnerItem(l, itemId);
    this.visits.assertWithinVisit(l.visit, b.startsAt, b.endsAt);
    await this.prisma.$transaction(async (tx) => {
      await tx.agendaChangeRequest.updateMany({ where: { agendaItemId: it.id, status: 'PENDING' }, data: { status: 'REJECTED', decidedAt: new Date() } }); // superseded by the new proposal
      await tx.agendaChangeRequest.create({ data: { agendaItemId: it.id, requestedByAccessLinkId: l.id, proposedStartsAt: b.startsAt, proposedEndsAt: b.endsAt, message: b.message } });
      await tx.visitAgendaItem.update({ where: { id: it.id }, data: { status: 'CHANGE_REQUESTED' } });
      await this.visits.history(l.visitId, `link:${l.id}`, 'partner.proposed', { partner: l.partner?.name, item: it.title, proposed: hm(b.startsAt) }, tx);
    });
    await this.visits.notifyCoordinator(l.visitId, `propose:${it.id}:${Date.now()}`, `${l.partner?.name} proposed a new time`,
      `${l.partner?.name} proposed ${hm(b.startsAt)} for "${it.title}" (currently ${hm(it.startsAt)}).${b.message ? `\nMessage: ${b.message}` : ''}`);
    return this.visits.linkView(l);
  }

  @Post('feedback')
  async feedback(@Param('token') token: string, @Body(new ZodPipe(fb)) b: z.infer<typeof fb>) {
    const l = await this.access.link(token);
    if (b.agendaItemId) {
      const it = await this.prisma.visitAgendaItem.findFirst({ where: { id: b.agendaItemId, visitId: l.visitId } });
      if (!it) throw new NotFoundException();
      if (l.audience === 'PARTNER' && it.partnerOrganizationId !== l.partnerOrganizationId) throw new ForbiddenException();
    } else if (l.audience === 'PARTNER') throw new BadRequestException('Partners give feedback per meeting.');
    await this.visits.saveFeedback(l.visitId, { type: l.audience === 'PARTNER' ? 'PARTNER' : 'GUEST', key: l.id }, b);
    return this.visits.linkView(l);
  }

  @Post('documents')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async upload(@Param('token') token: string, @UploadedFile() file: Express.Multer.File, @Body() b: { agendaItemId?: string }) {
    const l = await this.access.link(token);
    if (l.audience !== 'PARTNER') throw new ForbiddenException('Only partners can upload meeting material.');
    if (!b.agendaItemId) throw new BadRequestException('Choose the meeting this material belongs to.');
    await this.visits.partnerItem(l, b.agendaItemId);
    await this.visits.upload(l.visitId, file, 'PARTNERS', b.agendaItemId, { linkId: l.id });
    return this.visits.linkView(l);
  }

  @Get('documents/:docId')
  async download(@Param('token') token: string, @Param('docId') docId: string) {
    const l = await this.access.link(token);
    return this.visits.downloadUrl(docId, l.visitId, async (d) => {
      if (l.audience === 'GUEST') return d.visibility === 'GUEST';
      if (d.visibility !== 'PARTNERS') return false;
      if (!d.agendaItemId) return true;
      const it = await this.prisma.visitAgendaItem.findUnique({ where: { id: d.agendaItemId } });
      return it?.partnerOrganizationId === l.partnerOrganizationId;
    });
  }
}
