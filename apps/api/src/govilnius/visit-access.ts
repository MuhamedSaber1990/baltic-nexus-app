import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import type { AuthUser } from '../common/auth.js';
import { govCan, govLevel, type GovAction } from '../common/permissions.js';

/** The Go Vilnius agency's own organization. It is part of every visit and can't be removed from one. */
export const GO_VILNIUS_SLUG = 'go-vilnius';

export const VISIT_STATUSES = ['RFI_RECEIVED', 'PLANNED', 'IN_PROGRESS', 'AWAITING_FEEDBACK', 'COMPLETED', 'CANCELLED'] as const;
export const VISIT_SECTORS = ['FINTECH', 'LIFESCI', 'GBS', 'VC', 'OTHER'] as const;
export const VISITOR_TYPES = ['COMPANY', 'CONSULTANT', 'INVESTOR'] as const;
export const AGENDA_KINDS = ['MEETING', 'ACTIVITY', 'FLIGHT', 'HOTEL', 'TRANSPORT', 'MEAL'] as const;
export const BOOKABLE = new Set(['MEAL', 'HOTEL', 'TRANSPORT']);
export const COST_CATEGORIES = ['HOTEL', 'MEALS', 'TRANSPORT', 'VENUE', 'GIFTS', 'OTHER'] as const;

/** What one person may see and do on one visit. */
export interface VisitAccess {
  visitId: string;
  /** Go Vilnius staff (levels that see every visit): costs, hours, emails, tasks and internal notes. */
  internal: boolean;
  /** Documents: everyone but regional agencies. */
  documents: boolean;
  /** The person's own institution, if any. */
  orgId: string | null;
  can: (action: GovAction) => boolean;
}

/** YYYY-MM-DD to a date-only value. */
export const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
export const ymd = (d: Date) => d.toISOString().slice(0, 10);

@Injectable()
export class VisitAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Visit filter for the list and overview: all visits for staff, only their institution's for partners and regional agencies. */
  scope(u: AuthUser) {
    if (govCan(u, 'visits.viewAll')) return {};
    const orgId = u.gov?.orgId;
    return orgId ? { institutions: { some: { orgId } } } : { id: '00000000-0000-0000-0000-000000000000' };
  }

  /** Loads the visit if the person may see it (404 otherwise) and checks the action for edits (403). */
  async check(u: AuthUser, visitId: string, action?: GovAction): Promise<VisitAccess> {
    if (!govLevel(u)) throw new NotFoundException('Visit not found');
    const visit = await this.prisma.visit.findFirst({ where: { id: visitId, ...this.scope(u) }, select: { id: true } });
    if (!visit) throw new NotFoundException('Visit not found');
    if (action && !govCan(u, action)) throw new ForbiddenException('Your level in the visit manager does not include this.');
    const internal = govCan(u, 'visits.viewAll');
    return { visitId, internal, documents: govLevel(u) !== 'REGIONAL', orgId: u.gov?.orgId ?? null, can: (a) => govCan(u, a) };
  }

  goVilnius() {
    return this.prisma.organization.findUnique({ where: { slug: GO_VILNIUS_SLUG }, select: { id: true, name: true } });
  }
}
