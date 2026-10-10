import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  platformRole: 'USER' | 'ADMIN';
  status: 'ACTIVE' | 'REVIEW' | 'SUSPENDED';
  emailVerified: boolean;
  accountType: 'GENERAL' | 'INVESTOR' | 'BUSINESS' | 'STARTUP' | 'ENTREPRENEUR';
  onboarded: boolean;
  hasPassword: boolean;
  locale: 'en' | 'lt';
  /** Level in the Go Vilnius visit manager, with the institution the person works for. */
  gov: { level: GovLevel; orgId: string } | null;
  verifiedInvestor: boolean;
}

export type GovLevel = 'LEAD' | 'MEMBER' | 'PARTNER' | 'REGIONAL' | 'IT_ADMIN';

/** The current session, for actions that depend on how the user signed in. */
export interface SessionInfo { id: string; stepUpUntil: Date | null }

export type AuthedRequest = Request & { user?: AuthUser; session?: SessionInfo };

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | undefined =>
  ctx.switchToHttp().getRequest<AuthedRequest>().user);

/** Requires a signed-in, non-suspended user. */
@Injectable()
export class RequireUser implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const u = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!u) throw new UnauthorizedException('Sign in required');
    if (u.status === 'SUSPENDED') throw new ForbiddenException('Account suspended');
    return true;
  }
}

/** Requires a Baltic Nexus admin. */
@Injectable()
export class RequireAdmin implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const u = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!u) throw new UnauthorizedException('Sign in required');
    if (u.platformRole !== 'ADMIN') throw new ForbiddenException('Admin only');
    return true;
  }
}

export function requireUser(u: AuthUser | undefined): AuthUser {
  if (!u) throw new UnauthorizedException('Sign in required');
  return u;
}
