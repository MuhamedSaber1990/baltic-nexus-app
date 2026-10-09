import { Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { Can, can } from '../common/permissions.js';
import { GOAL_KEYS, INTERESTS } from '../common/taxonomy.js';

const TYPES = ['GENERAL', 'INVESTOR', 'BUSINESS', 'STARTUP', 'ENTREPRENEUR'] as const;

/** Fields other users may see about a person. The email address is never included. */
export const publicPerson = {
  id: true, displayName: true, accountType: true,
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
    return people;
  }

  /** A person's profile, for people who may search, or the person themself. Event and connection access comes later. */
  @Get(':id')
  async view(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const allowed = u.id === id || can(u, 'people.search');
    const p = allowed ? await this.prisma.user.findFirst({ where: { id, status: 'ACTIVE', ...(u.id === id ? {} : { profile: { is: { discoverable: true } } }) }, select: publicPerson }) : null;
    if (!p) throw new NotFoundException('This profile is not available.');
    return p;
  }
}
