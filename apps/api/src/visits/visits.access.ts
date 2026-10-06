import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { hashToken } from '../common/tokens.js';
import type { AuthUser } from '../common/auth.js';

/** Authorization for Visit Management. Every visit-scoped request goes through one of these checks. */
@Injectable()
export class VisitAccess {
  constructor(private readonly prisma: PrismaService) {}

  async hostIds(u: AuthUser): Promise<string[]> {
    if (u.platformRole === 'ADMIN') return (await this.prisma.hostOrganization.findMany({ select: { id: true } })).map((h) => h.id);
    return (await this.prisma.hostMembership.findMany({ where: { userId: u.id, status: 'ACTIVE' } })).map((m) => m.hostOrganizationId);
  }

  async requireHost(u: AuthUser, hostId?: string): Promise<string> {
    const ids = await this.hostIds(u);
    if (!ids.length) throw new ForbiddenException('Only visit coordinators can do this.');
    if (hostId && !ids.includes(hostId)) throw new ForbiddenException();
    return hostId ?? ids[0]!;
  }

  /** The visit, if the user coordinates for its host organization. */
  async visit(u: AuthUser, visitId: string) {
    const v = await this.prisma.visit.findUnique({ where: { id: visitId } });
    if (!v) throw new NotFoundException();
    if (!(await this.hostIds(u)).includes(v.hostOrganizationId)) throw new NotFoundException(); // do not reveal existence
    return v;
  }

  /** Resolve a partner or guest link. Expired or revoked links fail immediately. */
  async link(token: string) {
    const l = await this.prisma.visitAccessLink.findUnique({ where: { tokenHash: hashToken(token) }, include: { visit: true, partner: true, guest: true } });
    if (!l || l.revokedAt || l.expiresAt < new Date() || l.visit.status === 'CANCELLED') throw new NotFoundException('This link is no longer valid. Ask your coordinator for a new one.');
    await this.prisma.visitAccessLink.update({ where: { id: l.id }, data: { lastUsedAt: new Date() } });
    return l;
  }
}
