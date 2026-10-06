import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  platformRole: 'USER' | 'ADMIN';
  status: 'ACTIVE' | 'REVIEW' | 'SUSPENDED';
  emailVerified: boolean;
}

export type AuthedRequest = Request & { user?: AuthUser };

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
