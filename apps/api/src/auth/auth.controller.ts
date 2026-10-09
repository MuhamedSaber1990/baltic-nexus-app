import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, NotFoundException, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { SESSION_COOKIE, SessionService } from './session.service.js';
import { CodeService, normalizeEmail } from './code.service.js';
import { CurrentUser, RequireUser, type AuthUser, type AuthedRequest } from '../common/auth.js';
import { burnPasswordCheck, hashPassword, passwordProblem, verifyPassword } from '../common/password.js';
import { capabilities, roleOf } from '../common/permissions.js';
import { AuditService } from '../common/audit.service.js';
import { UnreadService } from '../network/realtime.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { config } from '../config.js';
import { Limit } from '../common/rate-limit.js';

const email = z.string().trim().email().max(254);
const codeRequest = z.object({ email, purpose: z.enum(['SIGN_IN', 'RESET']).default('SIGN_IN') });
const codeVerify = z.object({ email, code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'), purpose: z.enum(['SIGN_IN', 'RESET']).default('SIGN_IN') });
const login = z.object({ email, password: z.string().min(1).max(128) });
const setPassword = z.object({ password: z.string().max(128), currentPassword: z.string().max(128).optional() });

const STEP_UP_MINUTES = 15;
const MAX_FAILED_LOGINS = 10;
const LOCK_MINUTES = 15;

@Controller('auth')
export class AuthController {
  constructor(private readonly prisma: PrismaService, private readonly sessions: SessionService, private readonly codes: CodeService, private readonly audit: AuditService, private readonly unread: UnreadService) {}

  /** Emails a one-time code. Answers the same way whether or not the address has an account. */
  @Post('code/request')
  @HttpCode(202)
  @Limit.codeRequest()
  async requestCode(@Body(new ZodPipe(codeRequest)) b: z.infer<typeof codeRequest>) {
    await this.codes.request(b.email, b.purpose);
    return { ok: true };
  }

  /**
   * Checks a code and signs the user in, creating the account on first use. The session may set a
   * password without the current one for 15 minutes, which is how first sign-in and password reset work.
   */
  @Post('code/verify')
  @Limit.codeVerify()
  async verifyCode(@Body(new ZodPipe(codeVerify)) b: z.infer<typeof codeVerify>, @Res({ passthrough: true }) res: Response) {
    const address = await this.codes.verify(b.email, b.code, b.purpose);
    let user = await this.prisma.user.findUnique({ where: { email: address } });
    if (user?.status === 'SUSPENDED') throw new ForbiddenException('This account is suspended. Contact the Baltic Nexus team.');
    if (!user) {
      user = await this.prisma.user.create({ data: { email: address, displayName: address.split('@')[0]!.slice(0, 80), emailVerifiedAt: new Date() } });
      await this.audit.record(`user:${user.id}`, 'account.create', 'User', user.id);
    }
    // Admins come from configuration, and only after the address is proven by a code.
    const makeAdmin = user.platformRole !== 'ADMIN' && config().ADMIN_EMAILS.includes(address);
    user = await this.prisma.user.update({ where: { id: user.id }, data: {
      emailVerifiedAt: user.emailVerifiedAt ?? new Date(), failedLogins: 0, lockedUntil: null, ...(makeAdmin ? { platformRole: 'ADMIN', onboardedAt: user.onboardedAt ?? new Date() } : {}) } });
    await this.sessions.create(user.id, res, { method: 'CODE', stepUpMinutes: STEP_UP_MINUTES });
    return { needsPassword: !user.passwordHash || b.purpose === 'RESET', needsOnboarding: !user.onboardedAt };
  }

  /** Email and password. Locks the account for 15 minutes after 10 wrong passwords; a code still works meanwhile. */
  @Post('login')
  @Limit.login()
  async login(@Body(new ZodPipe(login)) b: z.infer<typeof login>, @Res({ passthrough: true }) res: Response) {
    const user = await this.prisma.user.findUnique({ where: { email: normalizeEmail(b.email) } });
    const wrong = new UnauthorizedException('Wrong email or password. No password yet? Sign in with an email code.');
    if (!user?.passwordHash) { await burnPasswordCheck(b.password); throw wrong; }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpException('Too many wrong passwords. Try again in 15 minutes or sign in with an email code.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!(await verifyPassword(b.password, user.passwordHash))) {
      const failed = user.failedLogins + 1;
      await this.prisma.user.update({ where: { id: user.id }, data: failed >= MAX_FAILED_LOGINS
        ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : { failedLogins: failed } });
      throw wrong;
    }
    if (user.status === 'SUSPENDED') throw new ForbiddenException('This account is suspended. Contact the Baltic Nexus team.');
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    await this.sessions.create(user.id, res, { method: 'PASSWORD' });
    return { needsOnboarding: !user.onboardedAt };
  }

  /** Sets or changes the password. Needs the current one unless the user just signed in with a code. Signs out other devices. */
  @Post('password')
  @UseGuards(RequireUser)
  async password(@CurrentUser() u: AuthUser, @Req() req: AuthedRequest, @Body(new ZodPipe(setPassword)) b: z.infer<typeof setPassword>) {
    const problem = passwordProblem(b.password);
    if (problem) throw new BadRequestException(problem);
    const stepUp = !!req.session?.stepUpUntil && req.session.stepUpUntil > new Date();
    if (!stepUp) {
      const row = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { passwordHash: true } });
      if (!row.passwordHash || !b.currentPassword || !(await verifyPassword(b.currentPassword, row.passwordHash))) {
        throw new ForbiddenException('Enter your current password, or sign in again with an email code to set a new one.');
      }
    }
    await this.prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(b.password), passwordSetAt: new Date(), failedLogins: 0, lockedUntil: null } });
    await this.sessions.revokeOthers(u.id, req.session?.id);
    if (req.session) await this.prisma.session.update({ where: { id: req.session.id }, data: { stepUpUntil: null } });
    await this.audit.record(`user:${u.id}`, 'account.password_set', 'User', u.id);
    return { ok: true };
  }

  /** Development and tests only: list demo accounts. */
  @Get('dev/users')
  async devUsers() {
    if (!config().DEMO_MODE) throw new NotFoundException();
    return this.prisma.user.findMany({ where: { isDemo: true }, orderBy: { createdAt: 'asc' }, select: { email: true, displayName: true, accountType: true, platformRole: true } });
  }

  /** Development and tests only: sign in as a demo account without a code. */
  @Post('dev/login')
  @Limit.signIn()
  async devLogin(@Body(new ZodPipe(z.object({ email }))) b: { email: string }, @Res({ passthrough: true }) res: Response) {
    if (!config().DEMO_MODE) throw new ForbiddenException('Demo sign-in is disabled');
    const user = await this.prisma.user.findFirst({ where: { email: normalizeEmail(b.email), isDemo: true } });
    if (!user) throw new NotFoundException('Unknown demo account. Run the seed first.');
    await this.sessions.create(user.id, res, { method: 'DEV' });
    return { ok: true };
  }

  @Post('logout')
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    await this.sessions.destroy(req.cookies?.[SESSION_COOKIE], res);
    return { ok: true };
  }

  /** The signed-in user, their role and what it allows, and the workspaces they can open. */
  @Get('me')
  async me(@CurrentUser() u: AuthUser | undefined, @Req() req: AuthedRequest) {
    if (!u) return { user: null, role: 'VISITOR', capabilities: [] };
    const [startups, membership, application, pages, unread] = await Promise.all([
      this.prisma.startupProfile.findMany({ where: { ownerUserId: u.id, visibilityStatus: { not: 'REMOVED' } }, select: { id: true, companyName: true, visibilityStatus: true } }),
      this.prisma.investorMembership.findFirst({ where: { userId: u.id, status: 'ACTIVE' }, include: { firm: { select: { id: true, name: true } } } }),
      this.prisma.roleApplication.findFirst({ where: { userId: u.id }, orderBy: { createdAt: 'desc' }, select: { requestedType: true, status: true, createdAt: true, decisionNote: true } }),
      this.prisma.businessMembership.findMany({ where: { userId: u.id, status: 'ACTIVE' }, select: { role: true, page: { select: { id: true, slug: true, name: true, kind: true } } } }),
      this.unread.counts(u.id),
    ]);
    return {
      user: u,
      role: roleOf(u),
      capabilities: capabilities(u),
      application,
      pages: pages.map((m) => ({ ...m.page, role: m.role })),
      unread,
      canSetPasswordWithoutCurrent: !!req.session?.stepUpUntil && req.session.stepUpUntil > new Date(),
      workspaces: {
        startups,
        investorFirm: membership ? { id: membership.firm.id, name: membership.firm.name, role: membership.role } : null,
        admin: u.platformRole === 'ADMIN',
      },
    };
  }
}
