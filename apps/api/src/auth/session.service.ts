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

  async create(userId: string, res: Response) {
    const token = newToken();
    await this.prisma.session.create({ data: { userId, tokenHash: hashToken(token), expiresAt: addDays(new Date(), SESSION_DAYS) } });
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: config().NODE_ENV === 'production', maxAge: SESSION_DAYS * 86_400_000, path: '/',
      ...(config().COOKIE_DOMAIN ? { domain: config().COOKIE_DOMAIN } : {}),
    });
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
      const s = await this.prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
      if (s && s.expiresAt > new Date()) {
        const u = s.user;
        req.user = { id: u.id, email: u.email, displayName: u.displayName, platformRole: u.platformRole, status: u.status, emailVerified: !!u.emailVerifiedAt };
      }
    }
    next();
  }
}
