import { Body, Controller, Get, NotFoundException, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { VisitAccess } from './visits.access.js';

const partner = z.object({ name: z.string().min(2).max(160), type: z.enum(['UNIVERSITY', 'AGENCY', 'VC', 'ACCELERATOR', 'CORPORATE', 'STARTUP', 'PUBLIC_SECTOR', 'OTHER']),
  website: z.url().optional(), notes: z.string().max(1000).optional() });
const contact = z.object({ name: z.string().min(2), role: z.string().max(80).optional(), email: z.email(), phone: z.string().max(40).optional() });

/** Partner directory of the coordinator's host organization. Contacts are business contacts supplied by partners or the host. */
@Controller('partners')
@UseGuards(RequireUser)
export class PartnersController {
  constructor(private readonly prisma: PrismaService, private readonly access: VisitAccess) {}

  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const hosts = await this.access.hostIds(u);
    return this.prisma.partnerOrganization.findMany({ where: { hostOrganizationId: { in: hosts } }, include: { contacts: { where: { active: true } }, _count: { select: { agendaItems: true } } }, orderBy: { name: 'asc' } });
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(partner)) b: z.infer<typeof partner>) {
    const hostOrganizationId = await this.access.requireHost(u);
    return this.prisma.partnerOrganization.create({ data: { ...b, hostOrganizationId } });
  }

  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(partner.partial())) b: Partial<z.infer<typeof partner>>) {
    await this.own(u, id);
    return this.prisma.partnerOrganization.update({ where: { id }, data: b });
  }

  @Post(':id/contacts')
  async addContact(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(contact)) b: z.infer<typeof contact>) {
    await this.own(u, id);
    return this.prisma.partnerContact.create({ data: { ...b, partnerOrganizationId: id } });
  }

  @Post(':id/contacts/:contactId/deactivate')
  async deactivate(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('contactId') contactId: string) {
    await this.own(u, id);
    await this.prisma.partnerContact.updateMany({ where: { id: contactId, partnerOrganizationId: id }, data: { active: false } });
    return { ok: true };
  }

  private async own(u: AuthUser, id: string) {
    const p = await this.prisma.partnerOrganization.findUnique({ where: { id } });
    if (!p || !(await this.access.hostIds(u)).includes(p.hostOrganizationId)) throw new NotFoundException();
    return p;
  }
}
