import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { loadHost, placeOf } from './host.js';
import type { Response } from 'express';
import type { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { Limit } from '../common/rate-limit.js';
import { hashToken } from '../common/tokens.js';
import { AuditService } from '../common/audit.service.js';
import { ymd } from './visit-access.js';
import { agendaIcsItems, visitorAgenda, type VisitorAgenda } from './visits.agenda.js';
import { buildCalendar } from '../calendar/ics.js';
import { config } from '../config.js';
import { agendaPdf } from './agenda-pdf.js';
import { nps } from './visits.service.js';
import { surveyBody } from './visits.schemas.js';

async function sendPdf(res: Response, a: VisitorAgenda, lang: string | undefined) {
  const l = lang === 'lt' ? 'lt' : 'en';
  const pdf = await agendaPdf(a, l);
  const name = `${a.company.replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-') || 'visit'}-${l === 'lt' ? 'darbotvarke' : 'agenda'}.pdf`;
  res.setHeader('content-type', 'application/pdf');
  res.setHeader('content-disposition', `attachment; filename="${encodeURIComponent(name)}"`);
  res.setHeader('cache-control', 'private, no-store');
  res.send(pdf);
}

/** The visitor's agenda by secret link (no sign-in) and the feedback survey after the visit. */
@Controller('vip')
export class VipController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async survey(token: string) {
    const s = await this.prisma.visitSurvey.findUnique({ where: { tokenHash: hashToken(token) },
      include: { visit: { select: { company: true, startDate: true, endDate: true } }, delegate: { select: { name: true } } } });
    if (!s) throw new NotFoundException('This survey link is not valid.');
    return s;
  }

  @Get('survey/:token')
  @Limit.tokenLink()
  async getSurvey(@Param('token') token: string) {
    const s = await this.survey(token);
    const host = await loadHost(this.prisma);
    return { company: s.visit.company, startDate: ymd(s.visit.startDate), endDate: ymd(s.visit.endDate), name: s.delegate?.name ?? null,
      expired: s.expiresAt < new Date(), answered: !!s.respondedAt, nps: s.nps, comment: s.comment, host: { name: host.name, place: placeOf(host).en, placeLt: placeOf(host).ltAcc } };
  }

  /** Saves (or changes) the answer and updates the visit's NPS from all answers. */
  @Post('survey/:token')
  @Limit.tokenLink()
  async answer(@Param('token') token: string, @Body(new ZodPipe(surveyBody)) b: z.infer<typeof surveyBody>) {
    const s = await this.survey(token);
    if (s.expiresAt < new Date()) throw new BadRequestException('This survey has closed.');
    await this.prisma.visitSurvey.update({ where: { id: s.id }, data: { nps: b.nps, comment: b.comment ?? null, respondedAt: new Date() } });
    const answers = await this.prisma.visitSurvey.findMany({ where: { visitId: s.visitId, nps: { not: null } }, select: { nps: true } });
    await this.prisma.visit.update({ where: { id: s.visitId }, data: { npsScore: nps(answers.map((x) => x.nps!)) } });
    await this.audit.record(`survey:${s.id}`, 'gov.survey.answer', 'Visit', s.visitId, { nps: b.nps });
    return { ok: true };
  }

  private async byToken(token: string) {
    const v = await this.prisma.visit.findUnique({ where: { shareTokenHash: hashToken(token) }, select: { id: true } });
    const a = v ? await visitorAgenda(this.prisma, v.id) : null;
    if (!a) throw new NotFoundException('This agenda link is not valid any more. Ask the visit team for a new one.');
    return a;
  }

  @Get(':token')
  @Limit.tokenLink()
  get(@Param('token') token: string) { return this.byToken(token); }

  @Get(':token/pdf')
  @Limit.tokenLink()
  async pdf(@Param('token') token: string, @Query('lang') lang: string | undefined, @Res() res: Response) {
    await sendPdf(res, await this.byToken(token), lang);
  }

  /** The agenda as a calendar that Apple, Google and Outlook can subscribe to. It stops when the link is replaced. */
  @Get(':token/agenda.ics')
  @Limit.tokenLink()
  async calendar(@Param('token') token: string, @Res() res: Response) {
    const a = await this.byToken(token);
    res.setHeader('content-type', 'text/calendar; charset=utf-8');
    res.setHeader('content-disposition', 'inline; filename="agenda.ics"');
    res.setHeader('cache-control', 'private, max-age=300');
    res.send(buildCalendar(`${a.company} (${a.host.name})`, agendaIcsItems(a, `${config().WEB_ORIGIN}/v/${token}`)));
  }
}

/** Visits where the signed-in person is a delegate, once Go Vilnius has shared the agenda. */
@Controller('me/visits')
@UseGuards(RequireUser)
export class MyVisitsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.visit.findMany({ where: { delegates: { some: { userId: u.id } }, shareTokenHash: { not: null }, status: { not: 'CANCELLED' } },
      orderBy: { startDate: 'desc' }, select: { id: true, refNo: true, company: true, location: true, startDate: true, endDate: true, status: true } });
    return rows.map((v) => ({ ...v, startDate: ymd(v.startDate), endDate: ymd(v.endDate) }));
  }

  private async mine(u: AuthUser, id: string) {
    const v = await this.prisma.visit.findFirst({ where: { id, delegates: { some: { userId: u.id } }, shareTokenHash: { not: null } }, select: { id: true } });
    const a = v ? await visitorAgenda(this.prisma, v.id) : null;
    if (!a) throw new NotFoundException('Visit not found');
    return a;
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.mine(u, id); }

  @Get(':id/pdf')
  async pdf(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('lang') lang: string | undefined, @Res() res: Response) {
    await sendPdf(res, await this.mine(u, id), lang);
  }
}
