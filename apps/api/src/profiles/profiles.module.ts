import { BadRequestException, Body, ConflictException, Controller, Get, Module, NotFoundException, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireAdmin, RequireUser, type AuthUser } from '../common/auth.js';
import { AuditService } from '../common/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { ACCOUNT_TYPES, GOAL_KEYS, GOALS, INTERESTS } from '../common/taxonomy.js';
import { config } from '../config.js';
import { tr } from '../common/i18n.js';

const url = z.string().trim().url().max(300);
const profile = z.object({
  displayName: z.string().trim().min(2).max(80),
  headline: z.string().trim().max(120).nullable().optional(),
  bio: z.string().trim().max(1500).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  country: z.string().trim().max(80).nullable().optional(),
  linkedinUrl: url.refine((v) => /linkedin\.com\//i.test(v), 'Use a LinkedIn profile link').nullable().optional(),
  industry: z.string().trim().max(80).nullable().optional(),
  interests: z.array(z.enum(INTERESTS as unknown as [string, ...string[]])).max(8),
  goals: z.array(z.enum(GOAL_KEYS as [string, ...string[]])).max(6),
  discoverable: z.boolean(),
  listedInGuestLists: z.boolean(),
});
const application = z.object({
  requestedType: z.enum(['INVESTOR', 'BUSINESS', 'STARTUP', 'ENTREPRENEUR']),
  organization: z.string().trim().min(2).max(160).optional(),
  website: url.optional(),
  linkedinUrl: url.optional(),
  note: z.string().trim().max(1000).optional(),
}).refine((a) => a.requestedType === 'ENTREPRENEUR' || !!a.organization, { message: 'Name your company, fund or startup', path: ['organization'] });
const decision = z.object({ note: z.string().trim().max(500).optional() });

/** Sample people (showcase data) use this address domain and cannot sign in. */
const SAMPLE_EMAIL_DOMAIN = '@sample.balticnexus.invalid';

const ROLE_NAME: Record<string, string> = { INVESTOR: 'Investor', BUSINESS: 'Business', STARTUP: 'Startup', ENTREPRENEUR: 'Entrepreneur' };
/** Role names in Lithuanian, for emails: nominative, and genitive for "application". */
const ROLE_LT: Record<string, { nom: string; gen: string }> = { INVESTOR: { nom: 'investuotojas', gen: 'investuotojo' }, BUSINESS: { nom: 'verslas', gen: 'verslo' }, STARTUP: { nom: 'startuolis', gen: 'startuolio' }, ENTREPRENEUR: { nom: 'verslininkas', gen: 'verslininko' } };

/** Lists the words used for interests, goals and account types. Public, so the sign-up wizard can show them. */
@Controller('meta')
export class MetaController {
  constructor(private readonly prisma: PrismaService) {}

  /** Public figures for the home page: upcoming Vilnius events, organizations, members and published ideas. Sample and demo data never count. */
  @Get('stats')
  async stats() {
    const now = new Date();
    const [events, organizations, members, ideas] = await Promise.all([
      this.prisma.event.count({ where: { status: 'PUBLISHED', visibility: 'PUBLIC', mergedIntoId: null, cancelledAt: null, startsAt: { gte: now } } }),
      this.prisma.organization.count({ where: { status: 'ACTIVE', isSample: false } }),
      this.prisma.user.count({ where: { onboardedAt: { not: null }, isDemo: false, status: 'ACTIVE', NOT: { email: { endsWith: SAMPLE_EMAIL_DOMAIN } } } }),
      this.prisma.idea.count({ where: { status: 'ACTIVE', author: { isDemo: false, NOT: { email: { endsWith: SAMPLE_EMAIL_DOMAIN } } } } }),
    ]);
    return { events, organizations, members, ideas };
  }

  @Get('taxonomy')
  taxonomy() {
    return { interests: INTERESTS, goals: GOAL_KEYS.map((k) => ({ key: k, label: GOALS[k].label })), accountTypes: ACCOUNT_TYPES };
  }
}

/** The signed-in person's profile, onboarding and role application. */
@Controller('me')
@UseGuards(RequireUser)
export class ProfileController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService) {}

  @Get('profile')
  async get(@CurrentUser() u: AuthUser) {
    const p = await this.prisma.profile.findUnique({ where: { userId: u.id } });
    return { displayName: u.displayName, ...(p ?? { headline: null, bio: null, city: null, country: null, linkedinUrl: null, industry: null, interests: [], goals: [], discoverable: true, listedInGuestLists: true }) };
  }

  @Put('profile')
  async put(@CurrentUser() u: AuthUser, @Body(new ZodPipe(profile)) b: z.infer<typeof profile>) {
    const { displayName, ...rest } = b;
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: u.id }, data: { displayName } }),
      this.prisma.profile.upsert({ where: { userId: u.id }, create: { userId: u.id, ...rest }, update: rest }),
    ]);
    return this.get({ ...u, displayName });
  }

  /** Interface and email language. */
  @Post('locale')
  async locale(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ locale: z.enum(['en', 'lt']) }))) b: { locale: 'en' | 'lt' }) {
    await this.prisma.user.update({ where: { id: u.id }, data: { locale: b.locale } });
    return { locale: b.locale };
  }

  /** Finishes onboarding: a name, at least one interest and goal, and a password. */
  @Post('onboarding/complete')
  async complete(@CurrentUser() u: AuthUser) {
    const p = await this.prisma.profile.findUnique({ where: { userId: u.id } });
    const missing = [
      ...(!p?.interests.length ? ['at least one interest'] : []),
      ...(!p?.goals.length ? ['at least one goal'] : []),
      ...(!u.hasPassword ? ['a password'] : []),
    ];
    if (missing.length) throw new BadRequestException(`Add ${missing.join(', ')} to finish.`);
    await this.prisma.user.update({ where: { id: u.id }, data: { onboardedAt: new Date() } });
    return { ok: true };
  }

  /** Asks an admin to approve a role. One pending application at a time; until approved the account stays General. */
  @Post('application')
  async apply(@CurrentUser() u: AuthUser, @Body(new ZodPipe(application)) b: z.infer<typeof application>) {
    if (u.accountType === b.requestedType) throw new BadRequestException(`Your account is already ${ROLE_NAME[b.requestedType]}.`);
    try {
      const app = await this.prisma.roleApplication.create({ data: { userId: u.id, ...b } });
      await this.audit.record(`user:${u.id}`, 'application.create', 'RoleApplication', app.id, { requestedType: b.requestedType });
      await this.mail.alertAdmins(`application-${app.id}`, 'A role application is waiting',
        `${u.displayName} (${u.email}) applied to be ${ROLE_NAME[b.requestedType]}${b.organization ? ` for ${b.organization}` : ''}.\n\nReview it: ${config().WEB_ORIGIN}/admin/approvals`);
      return app;
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You already have an application waiting for review.');
      throw e;
    }
  }

  @Post('application/withdraw')
  async withdraw(@CurrentUser() u: AuthUser) {
    const r = await this.prisma.roleApplication.updateMany({ where: { userId: u.id, status: 'PENDING' }, data: { status: 'WITHDRAWN', decidedAt: new Date() } });
    if (!r.count) throw new NotFoundException('No application is waiting.');
    return { ok: true };
  }
}

/** Admins approve or reject role applications. Approval changes the account type at once. */
@Controller('admin/applications')
@UseGuards(RequireAdmin)
export class AdminApplicationsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService) {}

  @Get()
  list(@Query('status') status = 'PENDING') {
    const s = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'].includes(status) ? status as 'PENDING' : 'PENDING';
    return this.prisma.roleApplication.findMany({ where: { status: s }, orderBy: { createdAt: s === 'PENDING' ? 'asc' : 'desc' }, take: 200,
      include: { user: { select: { id: true, email: true, displayName: true, accountType: true, createdAt: true, profile: { select: { headline: true, linkedinUrl: true, city: true } } } } } });
  }

  @Post(':id/:decision')
  async decide(@CurrentUser() admin: AuthUser, @Param('id') id: string, @Param('decision') d: string, @Body(new ZodPipe(decision)) b: z.infer<typeof decision>) {
    if (d !== 'approve' && d !== 'reject') throw new NotFoundException();
    const app = await this.prisma.roleApplication.findUnique({ where: { id }, include: { user: true } });
    if (!app || app.status !== 'PENDING') throw new NotFoundException('No pending application with this id.');
    const status = d === 'approve' ? 'APPROVED' as const : 'REJECTED' as const;
    await this.prisma.$transaction(async (tx) => {
      await tx.roleApplication.update({ where: { id }, data: { status, decidedById: admin.id, decidedAt: new Date(), decisionNote: b.note } });
      if (status === 'APPROVED') await tx.user.update({ where: { id: app.userId }, data: { accountType: app.requestedType } });
      await this.audit.record(`user:${admin.id}`, `application.${d}`, 'RoleApplication', id, { requestedType: app.requestedType }, tx);
    });
    const role = ROLE_NAME[app.requestedType];
    const rl = ROLE_LT[app.requestedType] ?? { nom: role!, gen: role! };
    const loc = app.user.locale;
    const name = app.user.displayName;
    await this.mail.send({ key: `application:${id}:${status}`, type: 'account.application_decision', to: app.user.email,
      subject: status === 'APPROVED'
        ? tr(loc, { en: `You're approved as ${role} on Baltic Nexus`, lt: `Jūsų vaidmuo „${rl.nom}“ Baltic Nexus platformoje patvirtintas` })
        : tr(loc, { en: `Your ${role} application on Baltic Nexus`, lt: `Jūsų ${rl.gen} vaidmens paraiška Baltic Nexus platformoje` }),
      text: status === 'APPROVED'
        ? tr(loc, {
          en: `Hello ${name},\n\nYour account is now approved as ${role}. Sign in to use everything this role includes: ${config().WEB_ORIGIN}/dashboard\n${b.note ? `\nNote from the team: ${b.note}\n` : ''}`,
          lt: `Sveiki, ${name},\n\nJūsų paskyrai patvirtintas vaidmuo „${rl.nom}“. Prisijunkite ir naudokitės visomis šio vaidmens galimybėmis: ${config().WEB_ORIGIN}/dashboard\n${b.note ? `\nKomandos pastaba: ${b.note}\n` : ''}` })
        : tr(loc, {
          en: `Hello ${name},\n\nWe couldn't approve your ${role} application this time. Your account stays a General account, so you can still attend events and meet people there.\n${b.note ? `\nReason: ${b.note}\n` : ''}\nReply to this email if you have questions.\n`,
          lt: `Sveiki, ${name},\n\nŠį kartą negalėjome patvirtinti jūsų ${rl.gen} vaidmens paraiškos. Jūsų paskyra lieka bendroji, todėl ir toliau galite dalyvauti renginiuose ir juose susipažinti su žmonėmis.\n${b.note ? `\nPriežastis: ${b.note}\n` : ''}\nJei turite klausimų, atsakykite į šį laišką.\n` }) });
    return { ok: true, status };
  }
}

/** Admins list accounts and hold or suspend them. Suspending signs the person out everywhere. */
@Controller('admin')
@UseGuards(RequireAdmin)
export class AdminUsersController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get('accounts')
  async accounts(@Query('q') q = '') {
    const term = q.trim().slice(0, 80);
    return this.prisma.user.findMany({ where: { isDemo: false, ...(term ? { OR: [{ email: { contains: term, mode: 'insensitive' } }, { displayName: { contains: term, mode: 'insensitive' } }] } : {}) },
      select: { id: true, displayName: true, email: true, status: true, accountType: true, platformRole: true, onboardedAt: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  @Post('users/:id/status')
  async userStatus(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ status: z.enum(['ACTIVE', 'REVIEW', 'SUSPENDED']) }))) b: { status: 'ACTIVE' | 'REVIEW' | 'SUSPENDED' }) {
    if (id === u.id) throw new BadRequestException('You cannot change your own status.');
    await this.prisma.user.update({ where: { id }, data: { status: b.status } });
    if (b.status === 'SUSPENDED') await this.prisma.session.deleteMany({ where: { userId: id } });
    await this.audit.record(`user:${u.id}`, 'user.status', 'User', id, { status: b.status });
    return { ok: true };
  }
}

@Module({ controllers: [MetaController, ProfileController, AdminApplicationsController, AdminUsersController] })
export class ProfilesModule {}
