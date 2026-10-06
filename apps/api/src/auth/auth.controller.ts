import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { OAuthService, providerEnabled, type Provider } from './oauth.service.js';
import { SESSION_COOKIE, SessionService } from './session.service.js';
import { CurrentUser, type AuthUser, type AuthedRequest } from '../common/auth.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { config } from '../config.js';
import { Limit } from '../common/rate-limit.js';

const providerSchema = z.enum(['google', 'microsoft']);

@Controller('auth')
export class AuthController {
  constructor(private readonly prisma: PrismaService, private readonly oauth: OAuthService, private readonly sessions: SessionService) {}

  /** Which sign-in options the login page should show. */
  @Get('options')
  options() {
    return { google: providerEnabled('google'), microsoft: providerEnabled('microsoft'), demo: config().DEMO_MODE };
  }

  @Get(':provider/start')
  @Limit.signIn()
  async start(@Param('provider', new ZodPipe(providerSchema)) p: Provider, @Query('returnTo') returnTo: string | undefined, @Res() res: Response) {
    res.redirect(await this.oauth.start(p, returnTo));
  }

  @Get(':provider/callback')
  @Limit.signIn()
  async callback(@Param('provider', new ZodPipe(providerSchema)) p: Provider, @Query('code') code: string, @Query('state') state: string, @Res() res: Response) {
    const web = config().WEB_ORIGIN;
    if (!code || !state) return res.redirect(`${web}/login?error=cancelled`);
    try {
      const { user, returnTo } = await this.oauth.finish(p, code, state);
      await this.sessions.create(user.id, res);
      res.redirect(`${web}${returnTo}`);
    } catch {
      res.redirect(`${web}/login?error=failed`);
    }
  }

  /** Demo personas for judging. Only available when DEMO_MODE=true. */
  @Get('demo/personas')
  async personas() {
    if (!config().DEMO_MODE) throw new NotFoundException();
    const users = await this.prisma.user.findMany({ where: { authProvider: 'DEMO' }, orderBy: { createdAt: 'asc' } });
    return users.map((u) => ({ key: u.providerSubject, name: u.displayName, email: u.email }));
  }

  @Post('demo')
  @Limit.signIn()
  async demo(@Body(new ZodPipe(z.object({ persona: z.string() }))) body: { persona: string }, @Res({ passthrough: true }) res: Response) {
    if (!config().DEMO_MODE) throw new ForbiddenException('Demo sign-in is disabled');
    const user = await this.prisma.user.findUnique({ where: { authProvider_providerSubject: { authProvider: 'DEMO', providerSubject: body.persona } } });
    if (!user) throw new NotFoundException('Unknown demo persona. Run the seed first.');
    await this.sessions.create(user.id, res);
    return { ok: true };
  }

  @Post('logout')
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    await this.sessions.destroy(req.cookies?.[SESSION_COOKIE], res);
    return { ok: true };
  }

  /** The signed-in user and the workspaces they can open. */
  @Get('me')
  async me(@CurrentUser() u: AuthUser | undefined) {
    if (!u) return { user: null };
    const [startups, membership, hosts] = await Promise.all([
      this.prisma.startupProfile.findMany({ where: { ownerUserId: u.id, visibilityStatus: { not: 'REMOVED' } }, select: { id: true, companyName: true, visibilityStatus: true } }),
      this.prisma.investorMembership.findFirst({ where: { userId: u.id, status: 'ACTIVE' }, include: { firm: { select: { id: true, name: true } } } }),
      this.prisma.hostMembership.findMany({ where: { userId: u.id, status: 'ACTIVE' }, include: { host: { select: { id: true, name: true } } } }),
    ]);
    return {
      user: u,
      workspaces: {
        startups,
        investorFirm: membership ? { id: membership.firm.id, name: membership.firm.name, role: membership.role } : null,
        hosts: hosts.map((h) => ({ id: h.host.id, name: h.host.name, role: h.role })),
        admin: u.platformRole === 'ADMIN',
      },
    };
  }
}
