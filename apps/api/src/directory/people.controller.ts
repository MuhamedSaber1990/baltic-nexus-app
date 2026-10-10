import { Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { Can, can } from '../common/permissions.js';
import { GOAL_KEYS, INTERESTS } from '../common/taxonomy.js';

const TYPES = ['GENERAL', 'INVESTOR', 'BUSINESS', 'STARTUP', 'ENTREPRENEUR'] as const;

/** Fields other users may see about a person. The email address is never included. */
export const publicPerson = {
  id: true, displayName: true, accountType: true, verifiedInvestorAt: true,
  profile: { select: { headline: true, bio: true, city: true, country: true, linkedinUrl: true, industry: true, interests: true, goals: true } },
  pageMemberships: { where: { status: 'ACTIVE' as const, page: { status: 'ACTIVE' as const } }, select: { title: true, role: true, page: { select: { slug: true, name: true, kind: true } } } },
};

/**
 * People search for Investors, Businesses and admins. Everyone else meets people through event guest
 * lists. Only finished, active profiles that opted in to discovery appear.
 */
@Controller('people')
@UseGuards(RequireUser)
export class PeopleController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Can('people.search')
  async search(@CurrentUser() u: AuthUser, @Query('q') q = '', @Query('type') type?: string, @Query('interest') interest?: string, @Query('goal') goal?: string, @Query('city') city?: string) {
    const term = q.trim().slice(0, 80);
    const people = await this.prisma.user.findMany({
      where: {
        id: { not: u.id }, status: 'ACTIVE', onboardedAt: { not: null },
        profile: { is: { discoverable: true,
          ...(interest && (INTERESTS as readonly string[]).includes(interest) ? { interests: { has: interest } } : {}),
          ...(goal && (GOAL_KEYS as string[]).includes(goal) ? { goals: { has: goal } } : {}),
          ...(city ? { city: { equals: city.trim(), mode: 'insensitive' } } : {}) } },
        ...((TYPES as readonly string[]).includes(type ?? '') ? { accountType: type as 'INVESTOR' } : {}),
        ...(term ? { OR: [{ displayName: { contains: term, mode: 'insensitive' } }, { profile: { is: { headline: { contains: term, mode: 'insensitive' } } } },
          { pageMemberships: { some: { status: 'ACTIVE', page: { name: { contains: term, mode: 'insensitive' } } } } }] } : {}),
      },
      orderBy: { displayName: 'asc' }, take: 100, select: publicPerson,
    });
    return people.map((p) => ({ ...p, verifiedInvestor: !!p.verifiedInvestorAt }));
  }

  /**
   * A person's profile. Visible to the person, to people they are connected with or have an open request
   * with, to people attending the same event while they are on its guest list, and (if they allow
   * discovery) to Investors, Businesses and admins.
   */
  @Get(':id')
  async view(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const p = await this.prisma.user.findFirst({ where: { id, status: 'ACTIVE' }, select: { ...publicPerson, profile: { select: { ...publicPerson.profile.select, discoverable: true } } } });
    if (!p || !(await this.canView(u, id, p.profile?.discoverable ?? false))) throw new NotFoundException('This profile is not available.');
    const { profile, ...rest } = p;
    return { ...rest, verifiedInvestor: !!rest.verifiedInvestorAt, profile: profile ? { ...profile, discoverable: undefined } : null };
  }

  private async canView(u: AuthUser, id: string, discoverable: boolean) {
    if (u.id === id || (discoverable && can(u, 'people.search'))) return true;
    const [low, high] = u.id < id ? [u.id, id] : [id, u.id];
    if (await this.prisma.connection.findFirst({ where: { userLowId: low, userHighId: high, status: { in: ['PENDING', 'ACCEPTED'] } }, select: { id: true } })) return true;
    const shared = await this.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM "EventAttendance" a JOIN "EventAttendance" b ON a."eventId" = b."eventId"
      WHERE a."userId" = ${u.id} AND b."userId" = ${id} AND b."listed" = true
        AND a."status" IN ('GOING', 'REGISTERED', 'CHECKED_IN') AND b."status" IN ('GOING', 'REGISTERED', 'CHECKED_IN')`;
    return Number(shared[0]?.n ?? 0) > 0;
  }
}
