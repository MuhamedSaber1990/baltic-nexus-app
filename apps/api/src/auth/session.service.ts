import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import { PrismaService } from '../prisma.service.js';
import { hashToken, newToken } from '../common/tokens.js';
import { addDays } from '../common/time.js';
import { config } from '../config.js';
import type { AuthedRequest } from '../common/auth.js';

export const SESSION_COOKIE = 'bn_session';
const SESSION_DAYS = 14;

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  /** Starts a session. `stepUpMinutes` lets the user set a password without the current one (right after a code sign-in). */
  async create(userId: string, res: Response, opts: { method: 'CODE' | 'PASSWORD' | 'INVITE' | 'DEV'; stepUpMinutes?: number }) {
    const token = newToken();
    await this.prisma.session.create({ data: { userId, tokenHash: hashToken(token), expiresAt: addDays(new Date(), SESSION_DAYS), authMethod: opts.method,
      stepUpUntil: opts.stepUpMinutes ? new Date(Date.now() + opts.stepUpMinutes * 60_000) : null } });
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: config().NODE_ENV === 'production', maxAge: SESSION_DAYS * 86_400_000, path: '/',
      ...(config().COOKIE_DOMAIN ? { domain: config().COOKIE_DOMAIN } : {}),
    });
  }

  /** Signs the user out everywhere except the given session (after a password change). */
  async revokeOthers(userId: string, keepSessionId: string | undefined) {
    await this.prisma.session.deleteMany({ where: { userId, ...(keepSessionId ? { id: { not: keepSessionId } } : {}) } });
  }

  async destroy(token: string | undefined, res: Response) {
    if (token) await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    res.clearCookie(SESSION_COOKIE, { path: '/', ...(config().COOKIE_DOMAIN ? { domain: config().COOKIE_DOMAIN } : {}) });
  }
}

/** Loads the signed-in user (if any) from the session cookie on every request. */
@Injectable()
export class SessionMiddleware implements NestMiddleware {
  constructor(private readonly prisma: PrismaService) {}
  async use(req: AuthedRequest, _res: Response, next: NextFunction) {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (token) {
      const s = await this.prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { include: { govAccess: { select: { level: true, orgId: true } } } } } });
      if (s && s.expiresAt > new Date()) {
        const u = s.user;
        req.user = { id: u.id, email: u.email, displayName: u.displayName, platformRole: u.platformRole, status: u.status, emailVerified: !!u.emailVerifiedAt,
          accountType: u.accountType, onboarded: !!u.onboardedAt, hasPassword: !!u.passwordHash,
          locale: u.locale === 'lt' ? 'lt' : 'en', gov: u.govAccess ?? null, verifiedInvestor: !!u.verifiedInvestorAt };
        req.session = { id: s.id, stepUpUntil: s.stepUpUntil };
      }
    }
    next();
  }
}
