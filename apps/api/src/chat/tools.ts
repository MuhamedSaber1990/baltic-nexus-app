import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { can, roleOf } from '../common/permissions.js';
import type { AuthUser } from '../common/auth.js';
import type { ToolSpec } from './chat-llm.service.js';

const ATTENDING = ['GOING', 'REGISTERED', 'CHECKED_IN', 'WAITLISTED'] as const;

interface Tool {
  spec: ToolSpec;
  /** Who may have the tool offered at all; the handler still checks the person's own permissions. */
  forVisitors: boolean;
  args: z.ZodType<Record<string, unknown>>;
  run: (u: AuthUser | undefined, args: Record<string, unknown>) => Promise<unknown>;
}

const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ToolSpec =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } } });

const vilnius = (d: Date | null) => d ? d.toLocaleString('en-GB', { timeZone: 'Europe/Vilnius', dateStyle: 'medium', timeStyle: 'short' }) : null;

/**
 * What the assistant may look up. Every tool only reads, and only what the asking person may already see
 * on the site; results carry links so the person can act on the page themselves.
 */
@Injectable()
export class AssistantTools {
  private readonly tools: Record<string, Tool>;

  constructor(private readonly prisma: PrismaService) {
    this.tools = {
      get_my_upcoming_events: {
        spec: fn('get_my_upcoming_events', 'Events the signed-in person is going to, registered for or waitlisted on, soonest first.'),
        forVisitors: false, args: z.object({}).passthrough(),
        run: async (u) => {
          const rows = await this.prisma.eventAttendance.findMany({ where: { userId: u!.id, status: { in: [...ATTENDING] },
            event: { OR: [{ endsAt: { gte: new Date() } }, { endsAt: null, startsAt: { gte: new Date(Date.now() - 6 * 3600_000) } }] } },
          include: { event: { select: { id: true, title: true, startsAt: true, venueName: true, city: true, cancelledAt: true } } }, orderBy: { event: { startsAt: 'asc' } }, take: 10 });
          return { events: rows.map((r) => ({ title: r.event.title, when: vilnius(r.event.startsAt), where: [r.event.venueName, r.event.city].filter(Boolean).join(', '),
            myStatus: r.status, cancelledByOrganizer: !!r.event.cancelledAt, link: `/events/${r.event.id}` })) };
        },
      },
      get_my_meetings: {
        spec: fn('get_my_meetings', 'Upcoming meetings of the signed-in person (proposed or accepted), with the other person and place.'),
        forVisitors: false, args: z.object({}).passthrough(),
        run: async (u) => {
          const rows = await this.prisma.meeting.findMany({ where: { OR: [{ organizerId: u!.id }, { inviteeId: u!.id }], status: { in: ['PROPOSED', 'ACCEPTED'] }, endsAt: { gte: new Date() } },
            include: { organizer: { select: { id: true, displayName: true } }, invitee: { select: { id: true, displayName: true } } }, orderBy: { startsAt: 'asc' }, take: 10 });
          return { meetings: rows.map((m) => ({ with: (m.organizerId === u!.id ? m.invitee : m.organizer).displayName, when: vilnius(m.startsAt), mode: m.mode,
            place: m.mode === 'ONLINE' ? 'online' : m.location, status: m.status, waitingForMe: m.status === 'PROPOSED' && m.inviteeId === u!.id, link: '/calendar' })) };
        },
      },
      get_my_role_application: {
        spec: fn('get_my_role_application', "The signed-in person's current role and the status of their latest role application, with the admin's note."),
        forVisitors: false, args: z.object({}).passthrough(),
        run: async (u) => {
          const a = await this.prisma.roleApplication.findFirst({ where: { userId: u!.id }, orderBy: { createdAt: 'desc' } });
          return { currentRole: roleOf(u), latestApplication: a ? { requestedRole: a.requestedType, status: a.status, submitted: vilnius(a.createdAt), decided: vilnius(a.decidedAt), adminNote: a.decisionNote } : null, link: '/account' };
        },
      },
      get_my_notifications: {
        spec: fn('get_my_notifications', 'Unread notification count and the five latest notifications of the signed-in person.'),
        forVisitors: false, args: z.object({}).passthrough(),
        run: async (u) => {
          const [unread, latest] = await Promise.all([
            this.prisma.notification.count({ where: { userId: u!.id, readAt: null } }),
            this.prisma.notification.findMany({ where: { userId: u!.id }, orderBy: { createdAt: 'desc' }, take: 5, select: { title: true, createdAt: true, readAt: true, link: true } }),
          ]);
          return { unread, latest: latest.map((n) => ({ title: n.title, when: vilnius(n.createdAt), read: !!n.readAt, link: n.link })), link: '/notifications' };
        },
      },
      search_events: {
        spec: fn('search_events', 'Search public upcoming events in Lithuania and online by words in the title or summary, within the next days.', {
          query: { type: 'string', description: 'Words to look for, e.g. "fintech" or "pitch". Empty for all.' },
          days: { type: 'integer', description: 'How many days ahead, 1 to 90. Default 30.' },
        }),
        forVisitors: true, args: z.object({ query: z.string().max(80).optional().default(''), days: z.coerce.number().int().min(1).max(90).optional().default(30) }),
        run: async (_u, a) => {
          const term = String(a.query).trim();
          const rows = await this.prisma.event.findMany({ where: { status: 'PUBLISHED', visibility: 'PUBLIC', mergedIntoId: null, cancelledAt: null,
            startsAt: { gte: new Date(), lte: new Date(Date.now() + Number(a.days) * 86_400_000) },
            ...(term ? { OR: [{ title: { contains: term, mode: 'insensitive' } }, { summary: { contains: term, mode: 'insensitive' } }] } : {}) },
          orderBy: { startsAt: 'asc' }, take: 8, select: { id: true, title: true, startsAt: true, venueName: true, city: true, priceType: true } });
          return { events: rows.map((e) => ({ title: e.title, when: vilnius(e.startsAt), where: [e.venueName, e.city].filter(Boolean).join(', '), price: e.priceType, link: `/events/${e.id}` })) };
        },
      },
      search_organizations: {
        spec: fn('search_organizations', 'Search organizations (companies, startups, investors, agencies, hubs) by name or industry. Only for roles allowed to search organizations.', {
          query: { type: 'string', description: 'Name or industry words.' },
        }, ['query']),
        forVisitors: false, args: z.object({ query: z.string().min(1).max(80) }),
        run: async (u, a) => {
          if (!can(u, 'pages.search')) return { notAllowed: true, reason: 'Searching organizations is for Startups, Entrepreneurs, Investors and Businesses. The person can apply for a role on the account page.', link: '/account' };
          const term = String(a.query).trim();
          const rows = await this.prisma.organization.findMany({ where: { status: 'ACTIVE', OR: [{ name: { contains: term, mode: 'insensitive' } }, { industry: { contains: term, mode: 'insensitive' } }] },
            orderBy: [{ trustScore: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }], take: 8, select: { slug: true, name: true, kind: true, industry: true, city: true, trustScore: true, trustTier: true } });
          return { organizations: rows.map((o) => ({ name: o.name, category: o.kind, industry: o.industry, city: o.city, trustScore: o.trustScore, trustTier: o.trustTier, link: `/organizations/${o.slug}` })) };
        },
      },
      offer_human_support: {
        spec: fn('offer_human_support', 'Open the support form, prefilled, so the person can send their question to the Baltic Nexus team. Use when the help articles do not answer, when something looks broken, or when the person asks for a human. Nothing is sent until the person confirms.', {
          subject: { type: 'string', description: 'A short subject, under 80 characters.' },
          summary: { type: 'string', description: 'What the person needs, in their own language, in 1-3 sentences.' },
        }, ['subject', 'summary']),
        forVisitors: true, args: z.object({ subject: z.string().max(120), summary: z.string().max(1000) }),
        run: async (_u, a) => ({ formShown: true, subject: a.subject, summary: a.summary }),
      },
    };
  }

  specs(u: AuthUser | undefined): ToolSpec[] {
    return Object.values(this.tools).filter((t) => u || t.forVisitors).map((t) => t.spec);
  }

  /** Runs a tool the model asked for. Unknown tools, visitor-only limits and bad arguments come back as errors for the model. */
  async run(u: AuthUser | undefined, name: string, rawArgs: string): Promise<unknown> {
    const tool = this.tools[name];
    if (!tool || (!u && !tool.forVisitors)) return { error: u ? 'unknown_tool' : 'sign_in_required', link: '/login' };
    let parsed: unknown = {};
    try { parsed = rawArgs ? JSON.parse(rawArgs) : {}; } catch { return { error: 'invalid_arguments' }; }
    const args = tool.args.safeParse(parsed);
    if (!args.success) return { error: 'invalid_arguments' };
    return tool.run(u, args.data);
  }
}
