import { Controller, Get, Global, Injectable, Module, OnModuleInit, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { MATCH_THRESHOLD, score, type Match, type MatchProfile, type Role } from '../matching/score.js';
import { GroqService } from './groq.service.js';

export const matchOpinion = z.object({ fit: z.number().min(0).max(1), explanation: z.string().max(300), talking_points: z.array(z.string().max(160)).max(2).default([]) });
export type MatchOpinion = z.infer<typeof matchOpinion>;

const ATTENDING = ['GOING', 'REGISTERED', 'CHECKED_IN'] as const;

/** Anonymized view of a profile: role and keyword lists only, never names, emails or free text. */
const anon = (p: MatchProfile) => ({ role: p.role, interests: [...p.interests].sort(), goals: [...p.goals].sort(), industry: p.industry?.trim().toLowerCase() || null });

/** Matches people on profile interests and goals. The algorithm ranks; the model only adds an explanation. */
@Injectable()
export class MatchingService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly groq: GroqService, private readonly queue: QueueService) {}

  onModuleInit() {
    this.queue.register('ai.match', (d: { a: string; b: string }) => this.explain(d.a, d.b).then(() => undefined));
  }

  async profiles(ids: string[]) {
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, accountType: true, profile: { select: { interests: true, goals: true, industry: true } } } });
    return new Map(users.map((u) => [u.id, { role: u.accountType as Role, interests: u.profile?.interests ?? [], goals: u.profile?.goals ?? [], industry: u.profile?.industry ?? null } satisfies MatchProfile]));
  }

  /** Scores every candidate for the viewer and keeps those above the threshold, best first. */
  async rank(viewerId: string, candidateIds: string[]) {
    const map = await this.profiles([viewerId, ...candidateIds]);
    const me = map.get(viewerId);
    if (!me) return [];
    return candidateIds.flatMap((id) => { const p = map.get(id); return p ? [{ userId: id, match: score(me, p) }] : []; })
      .filter((r) => r.match.total >= MATCH_THRESHOLD).sort((a, b) => b.match.total - a.match.total);
  }

  private opinionInput(a: MatchProfile, b: MatchProfile, m: Match) {
    return { a: anon(a), b: anon(b), algorithm: { score: m.total, reasons: m.reasons } };
  }

  /** The cached second opinion for a pair, if any. Never calls the model. */
  async cachedOpinion(viewerId: string, otherId: string): Promise<MatchOpinion | null> {
    const map = await this.profiles([viewerId, otherId]);
    const a = map.get(viewerId), b = map.get(otherId);
    if (!a || !b) return null;
    return this.groq.cached('match', this.opinionInput(a, b, score(a, b)), matchOpinion);
  }

  /** Asks for a second opinion in the background. */
  async requestOpinion(viewerId: string, otherId: string) {
    if (!this.groq.enabled()) return;
    await this.queue.add('ai.match', { a: viewerId, b: otherId }, { jobId: `match-${viewerId}-${otherId}`, attempts: 1 });
  }

  async explain(viewerId: string, otherId: string) {
    const map = await this.profiles([viewerId, otherId]);
    const a = map.get(viewerId), b = map.get(otherId);
    if (!a || !b) return null;
    const m = score(a, b);
    const input = this.opinionInput(a, b, m);
    return this.groq.ask('match', input, {
      system: 'You help professionals at startup and investor events decide whether to meet. You see two anonymous profiles made of a role and keyword lists, plus an algorithm score. Reply with JSON only: {"fit": number 0..1, "explanation": one or two sentences addressed to person A about why meeting B may or may not be useful, "talking_points": up to two short conversation openers}. Do not invent facts beyond the keywords.',
      user: JSON.stringify(input),
    }, matchOpinion);
  }

  /** Up to five people worth meeting at the viewer's upcoming events. */
  async suggestions(viewerId: string) {
    const mine = await this.prisma.eventAttendance.findMany({ where: { userId: viewerId, status: { in: [...ATTENDING] }, event: { startsAt: { gte: new Date(Date.now() - 3 * 3600_000) } } },
      select: { eventId: true, event: { select: { title: true, startsAt: true } } } });
    if (!mine.length) return [];
    const others = await this.prisma.eventAttendance.findMany({ where: { eventId: { in: mine.map((m) => m.eventId) }, userId: { not: viewerId }, listed: true, status: { in: [...ATTENDING] }, user: { status: 'ACTIVE' } },
      select: { userId: true, eventId: true } });
    const eventOf = new Map(others.map((o) => [o.userId, o.eventId]));
    // People the viewer is already connected with (or waiting on) aren't suggested again.
    const connected = new Set((await this.prisma.connection.findMany({ where: { status: { in: ['PENDING', 'ACCEPTED'] }, OR: [{ requesterId: viewerId }, { addresseeId: viewerId }] }, select: { requesterId: true, addresseeId: true } }))
      .map((c) => (c.requesterId === viewerId ? c.addresseeId : c.requesterId)));
    const ranked = (await this.rank(viewerId, [...eventOf.keys()].filter((id) => !connected.has(id)))).slice(0, 5);
    const people = await this.prisma.user.findMany({ where: { id: { in: ranked.map((r) => r.userId) } }, select: { id: true, displayName: true, accountType: true, profile: { select: { headline: true } } } });
    return ranked.map((r) => {
      const ev = mine.find((m) => m.eventId === eventOf.get(r.userId))!;
      return { person: people.find((p) => p.id === r.userId), score: r.match.total, reasons: r.match.reasons, event: { id: ev.eventId, title: ev.event.title, startsAt: ev.event.startsAt } };
    });
  }
}

@Controller('matching')
@UseGuards(RequireUser)
export class MatchingController {
  constructor(private readonly matching: MatchingService) {}
  @Get('suggestions')
  suggestions(@CurrentUser() u: AuthUser) { return this.matching.suggestions(u.id); }
}

@Global()
@Module({ providers: [GroqService, MatchingService], controllers: [MatchingController], exports: [GroqService, MatchingService] })
export class AiModule {}
