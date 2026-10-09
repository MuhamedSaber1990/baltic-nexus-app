import { applyDecorators, CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest, AuthUser } from './auth.js';

export type Role = 'VISITOR' | 'GENERAL' | 'INVESTOR' | 'BUSINESS' | 'STARTUP' | 'ENTREPRENEUR' | 'ADMIN';

export const ACTIONS = [
  'events.register',       // register for or attend events
  'events.create',         // create native events (startups and entrepreneurs: reviewed by an admin first)
  'events.createDirect',   // publish native events without review
  'events.invite',         // invite people to own events
  'people.search',         // search all people (others find people only inside event guest lists)
  'pages.search',          // search Business Pages
  'pages.create',          // create a Business Page
  'ideas.browse',          // browse the Idea Panel
  'ideas.requestContact',  // ask an idea's author for contact
  'ideas.create',          // post pitches, patents and concepts
  'connect.anyone',        // send a connection request to anyone
  'connect.coAttendee',    // connect with people attending the same event
  'connect.viaPage',       // contact a Business Page found in search
  'chat', 'meetings', 'calendar',
  'admin',
] as const;
export type Action = (typeof ACTIONS)[number];

const REGISTERED: Action[] = ['events.register', 'connect.coAttendee', 'chat', 'meetings', 'calendar'];
const FOUNDER: Action[] = [...REGISTERED, 'events.create', 'events.invite', 'pages.search', 'pages.create', 'ideas.create', 'connect.viaPage'];
const TRUSTED: Action[] = [...REGISTERED, 'events.create', 'events.createDirect', 'events.invite', 'people.search', 'pages.search', 'pages.create',
  'ideas.browse', 'ideas.requestContact', 'connect.anyone', 'connect.viaPage'];

/** The single source of truth for what each role may do. Context rules (same event, blocks) live in the feature code. */
export const CAN: Record<Role, ReadonlySet<Action>> = {
  VISITOR: new Set(),
  GENERAL: new Set(REGISTERED),
  STARTUP: new Set(FOUNDER),
  ENTREPRENEUR: new Set(FOUNDER),
  BUSINESS: new Set(TRUSTED),
  INVESTOR: new Set(TRUSTED),
  ADMIN: new Set(ACTIONS),
};

export function roleOf(u: AuthUser | undefined): Role {
  if (!u) return 'VISITOR';
  if (u.platformRole === 'ADMIN') return 'ADMIN';
  return u.accountType;
}

export function can(u: AuthUser | undefined, action: Action): boolean {
  if (u?.status === 'SUSPENDED') return false;
  return CAN[roleOf(u)].has(action);
}

export function capabilities(u: AuthUser | undefined): Action[] {
  return ACTIONS.filter((a) => can(u, a));
}

const CAN_KEY = 'can';

@Injectable()
export class CanGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const needed = this.reflector.getAllAndOverride<Action[]>(CAN_KEY, [ctx.getHandler(), ctx.getClass()]) ?? [];
    const u = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!u) throw new UnauthorizedException('Sign in required');
    if (u.status === 'SUSPENDED') throw new ForbiddenException('Account suspended');
    if (!needed.every((a) => can(u, a))) throw new ForbiddenException('Your role does not include this. Apply for a role on your account page.');
    return true;
  }
}

/** Requires a signed-in user whose role includes every listed action. */
export const Can = (...actions: Action[]) => applyDecorators(SetMetadata(CAN_KEY, actions), UseGuards(CanGuard));
