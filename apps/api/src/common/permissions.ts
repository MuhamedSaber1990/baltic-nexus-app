import { applyDecorators, CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest, AuthUser, GovLevel } from './auth.js';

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

// ---------------------------------------------------------------- Go Vilnius visit manager

export const GOV_ACTIONS = [
  'visits.view',            // see visits (partners and regional agencies: only visits their institution is part of)
  'visits.viewAll',         // see every visit, not only those of the own institution
  'visits.create',          // create visits, from templates or blank
  'visits.edit',            // edit visit details, delegates, tasks and costs
  'agenda.edit',            // add, change and remove agenda items; change dates and place
  'agenda.propose',         // propose an agenda item for the Lead to approve
  'agenda.approve',         // approve or reject proposals, mark the agenda final, share it with the visitor
  'timeplace.confirm',      // confirm the visit dates and place for the own institution
  'institutions.add',       // invite an institution to a visit
  'institutions.remove',    // remove an institution from a visit
  'bookings.manage',        // restaurant and other booking requests
  'emails.send',            // send visit emails
  'documents.upload',       // upload visit documents
  'documents.delete',
  'templates.manage',       // agenda templates
  'data.manage',            // RFI archive, Data Hub sections and gaps, issues
  'feedback.view',          // visit and institution feedback, issues
  'users.manage',           // grant and change visit manager levels
] as const;
export type GovAction = (typeof GOV_ACTIONS)[number];

const LEAD_ONLY: GovAction[] = ['agenda.approve'];
const STAFF: GovAction[] = ['visits.view', 'visits.viewAll', 'visits.create', 'visits.edit', 'agenda.edit', 'agenda.propose', 'timeplace.confirm', 'institutions.add',
  'bookings.manage', 'emails.send', 'documents.upload', 'documents.delete', 'templates.manage', 'data.manage', 'feedback.view'];

/** Levels from the Go Vilnius prototype's role matrix. */
export const GOV_CAN: Record<GovLevel, ReadonlySet<GovAction>> = {
  LEAD: new Set([...STAFF, ...LEAD_ONLY, 'institutions.remove', 'users.manage']),
  MEMBER: new Set(STAFF),
  IT_ADMIN: new Set([...STAFF, 'institutions.remove', 'users.manage']),
  PARTNER: new Set(['visits.view', 'agenda.edit', 'agenda.propose', 'timeplace.confirm', 'documents.upload', 'feedback.view']),
  REGIONAL: new Set(['visits.view', 'timeplace.confirm']),
};

/** Platform admins act as IT admins of the visit manager until real people are assigned. */
export function govLevel(u: AuthUser | undefined): GovLevel | null {
  if (!u || u.status === 'SUSPENDED') return null;
  return u.gov?.level ?? (u.platformRole === 'ADMIN' ? 'IT_ADMIN' : null);
}

export function govCan(u: AuthUser | undefined, action: GovAction): boolean {
  const level = govLevel(u);
  return !!level && GOV_CAN[level].has(action);
}

export function govCapabilities(u: AuthUser | undefined): GovAction[] {
  return GOV_ACTIONS.filter((a) => govCan(u, a));
}

const GOV_KEY = 'govCan';

@Injectable()
export class GovGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const needed = this.reflector.getAllAndOverride<GovAction[]>(GOV_KEY, [ctx.getHandler(), ctx.getClass()]) ?? [];
    const u = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!u) throw new UnauthorizedException('Sign in required');
    if (!govLevel(u)) throw new ForbiddenException('This area is for the visit team and partner institution staff.');
    if (!needed.every((a) => govCan(u, a))) throw new ForbiddenException('Your level in the visit manager does not include this.');
    return true;
  }
}

/** Requires a Go Vilnius level that includes every listed action. Visit-level scoping (own institution) is checked in the service. */
export const GovCan = (...actions: GovAction[]) => applyDecorators(SetMetadata(GOV_KEY, actions), UseGuards(GovGuard));
