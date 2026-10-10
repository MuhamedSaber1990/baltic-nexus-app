import { Controller, Get, Module, NotFoundException, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { formatInTimeZone } from 'date-fns-tz';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireAdmin, type AuthUser } from '../common/auth.js';
import { AuditService } from '../common/audit.service.js';
import { addDays, VILNIUS } from '../common/time.js';
import { config } from '../config.js';

const range = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
type Range = z.infer<typeof range>;

export interface VisitItem {
  type: 'EVENT' | 'MEETING'; at: Date; endsAt: Date | null; title: string; where: string | null;
  status: string; with: string | null; atEvent: string | null; rating: number | null;
}

/** Midnight Vilnius time is close enough to UTC midnight for a report that groups by day; the window is inclusive. */
function window(r: Range) {
  const from = r.from ? new Date(`${r.from}T00:00:00Z`) : addDays(new Date(), -90);
  const to = r.to ? new Date(`${r.to}T23:59:59Z`) : addDays(new Date(), 90);
  if (to < from) throw new NotFoundException('The end date is before the start date.');
  return { from, to: to.getTime() - from.getTime() > 400 * 86_400_000 ? addDays(from, 400) : to };
}

const ATTENDING = ['GOING', 'REGISTERED', 'WAITLISTED', 'CHECKED_IN'] as const;

/**
 * The Investor Visit Report: where and when each investor goes (events they attend and meetings they hold),
 * computed from platform data on every request. Admins only, and every view or export is recorded.
 */
@Controller('admin/reports/investors')
@UseGuards(RequireAdmin)
export class InvestorReportController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private investors(id?: string) {
    return this.prisma.user.findMany({ where: { accountType: 'INVESTOR', status: 'ACTIVE', ...(config().DEMO_MODE ? {} : { isDemo: false }), ...(id ? { id } : {}) }, orderBy: { displayName: 'asc' },
      select: { id: true, displayName: true, email: true, profile: { select: { headline: true, city: true } },
        pageMemberships: { where: { status: 'ACTIVE' }, select: { title: true, page: { select: { name: true, slug: true, kind: true } } } } } });
  }

  /** Every event and meeting of these investors inside the window, oldest first, with their own feedback rating. */
  private async timelines(ids: string[], w: { from: Date; to: Date }) {
    const [attendance, meetings, feedback] = await Promise.all([
      this.prisma.eventAttendance.findMany({ where: { userId: { in: ids }, status: { in: [...ATTENDING] }, event: { startsAt: { gte: w.from, lte: w.to }, cancelledAt: null, mergedIntoId: null } },
        include: { event: { select: { id: true, title: true, startsAt: true, endsAt: true, venueName: true, city: true } } } }),
      this.prisma.meeting.findMany({ where: { status: 'ACCEPTED', startsAt: { gte: w.from, lte: w.to }, OR: [{ organizerId: { in: ids } }, { inviteeId: { in: ids } }] },
        include: { organizer: { select: { id: true, displayName: true, accountType: true } }, invitee: { select: { id: true, displayName: true, accountType: true } } } }),
      this.prisma.feedbackRequest.findMany({ where: { userId: { in: ids }, respondedAt: { not: null } }, select: { userId: true, eventId: true, meetingId: true, rating: true } }),
    ]);
    const eventTitles = new Map((await this.prisma.event.findMany({ where: { id: { in: meetings.map((m) => m.eventId).filter((x): x is string => !!x) } }, select: { id: true, title: true } })).map((e) => [e.id, e.title]));
    const rating = new Map(feedback.map((f) => [`${f.userId}:${f.eventId ?? f.meetingId}`, f.rating]));
    const out = new Map<string, VisitItem[]>(ids.map((id) => [id, []]));
    for (const a of attendance) out.get(a.userId)!.push({ type: 'EVENT', at: a.event.startsAt, endsAt: a.event.endsAt, title: a.event.title,
      where: [a.event.venueName, a.event.city].filter(Boolean).join(', ') || null, status: a.status, with: null, atEvent: null, rating: rating.get(`${a.userId}:${a.event.id}`) ?? null });
    for (const m of meetings) for (const [me, other] of [[m.organizer, m.invitee], [m.invitee, m.organizer]] as const) {
      if (!out.has(me.id)) continue;
      out.get(me.id)!.push({ type: 'MEETING', at: m.startsAt, endsAt: m.endsAt, title: `Meeting with ${other.displayName}`, where: m.mode === 'ONLINE' ? 'Online' : m.location,
        status: m.endsAt < new Date() ? 'HELD' : 'PLANNED', with: `${other.displayName} (${other.accountType.toLowerCase()})`, atEvent: m.eventId ? eventTitles.get(m.eventId) ?? null : null,
        rating: rating.get(`${me.id}:${m.id}`) ?? null });
    }
    for (const list of out.values()) list.sort((a, b) => a.at.getTime() - b.at.getTime());
    return out;
  }

  @Get()
  async list(@CurrentUser() admin: AuthUser, @Query(new ZodPipe(range)) q: Range) {
    const w = window(q);
    const people = await this.investors();
    const lines = await this.timelines(people.map((p) => p.id), w);
    const ideaRequests = new Map((await this.prisma.contactRequest.groupBy({ by: ['requesterId'], where: { requesterId: { in: people.map((p) => p.id) }, createdAt: { gte: w.from, lte: w.to } }, _count: true }))
      .map((g) => [g.requesterId, g._count]));
    await this.audit.record(`user:${admin.id}`, 'report.investors.view', 'Report', 'investors', { from: w.from, to: w.to });
    const now = new Date();
    return {
      from: w.from, to: w.to,
      investors: people.map((p) => {
        const items = lines.get(p.id)!;
        const ratings = items.map((i) => i.rating).filter((r): r is number => r != null);
        return { id: p.id, displayName: p.displayName, email: p.email, headline: p.profile?.headline ?? null, city: p.profile?.city ?? null,
          firms: p.pageMemberships.map((m) => m.page.name),
          events: items.filter((i) => i.type === 'EVENT').length, checkedIn: items.filter((i) => i.status === 'CHECKED_IN').length,
          meetings: items.filter((i) => i.type === 'MEETING').length, ideaRequests: ideaRequests.get(p.id) ?? 0,
          averageRating: ratings.length ? Math.round((ratings.reduce((s, r) => s + r, 0) / ratings.length) * 10) / 10 : null,
          last: [...items].reverse().find((i) => i.at <= now) ?? null, next: items.find((i) => i.at > now) ?? null };
      }).sort((a, b) => (b.events + b.meetings) - (a.events + a.meetings) || a.displayName.localeCompare(b.displayName)),
    };
  }

  /** One file with every visit in the window, one row each, for spreadsheets. Declared before :id. */
  @Get('export.csv')
  async csv(@CurrentUser() admin: AuthUser, @Query(new ZodPipe(range)) q: Range, @Res() res: Response) {
    const w = window(q);
    const people = await this.investors();
    const lines = await this.timelines(people.map((p) => p.id), w);
    const rows = [['Investor', 'Email', 'Firm', 'Type', 'Starts (Vilnius)', 'Ends (Vilnius)', 'What', 'Where', 'Status', 'With', 'At event', 'Their rating']];
    const local = (d: Date | null) => d ? formatInTimeZone(d, VILNIUS, 'yyyy-MM-dd HH:mm') : '';
    for (const p of people) for (const i of lines.get(p.id)!) rows.push([p.displayName, p.email, p.pageMemberships.map((m) => m.page.name).join('; '), i.type === 'EVENT' ? 'Event' : 'Meeting',
      local(i.at), local(i.endsAt), i.title, i.where ?? '', i.status.toLowerCase().replace('_', ' '), i.with ?? '', i.atEvent ?? '', i.rating?.toString() ?? '']);
    await this.audit.record(`user:${admin.id}`, 'report.investors.export', 'Report', 'investors', { from: w.from, to: w.to, rows: rows.length - 1 });
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('content-disposition', `attachment; filename="investor-visits-${formatInTimeZone(w.from, VILNIUS, 'yyyy-MM-dd')}-to-${formatInTimeZone(w.to, VILNIUS, 'yyyy-MM-dd')}.csv"`);
    res.send('﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'));
  }

  @Get(':id')
  async one(@CurrentUser() admin: AuthUser, @Param('id') id: string, @Query(new ZodPipe(range)) q: Range) {
    const w = window(q);
    const [p] = await this.investors(id);
    if (!p) throw new NotFoundException('No approved investor with this id.');
    const items = (await this.timelines([id], w)).get(id)!;
    await this.audit.record(`user:${admin.id}`, 'report.investors.detail', 'User', id, { from: w.from, to: w.to });
    return { from: w.from, to: w.to, investor: { id: p.id, displayName: p.displayName, email: p.email, headline: p.profile?.headline ?? null, city: p.profile?.city ?? null,
      firms: p.pageMemberships.map((m) => ({ name: m.page.name, slug: m.page.slug, title: m.title })) }, items };
  }
}

/** Quotes a CSV cell, and defuses values a spreadsheet would run as a formula. */
export function csvCell(v: string) {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

@Module({ controllers: [InvestorReportController] })
export class ReportsModule {}
