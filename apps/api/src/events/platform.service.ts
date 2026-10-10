import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { can } from '../common/permissions.js';
import type { AuthUser } from '../common/auth.js';
import { config } from '../config.js';
import type { Event, Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
export const ATTENDING = ['GOING', 'REGISTERED', 'CHECKED_IN'] as const;
const vilnius = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vilnius', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);

/** Native events (registration, capacity, waitlist, private access, check-in) and attendance for all events. */
@Injectable()
export class EventPlatformService {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService) {}

  /** Organizers: the creator of a native event, admins of its organizer page, and platform admins. */
  async isOrganizer(u: AuthUser | undefined, e: Pick<Event, 'origin' | 'createdByUserId' | 'organizerPageId'>) {
    if (!u) return false;
    if (can(u, 'admin')) return true;
    if (e.origin !== 'NATIVE') return false;
    if (e.createdByUserId === u.id) return true;
    if (!e.organizerPageId) return false;
    return !!(await this.prisma.organizationMember.findFirst({ where: { pageId: e.organizerPageId, userId: u.id, status: 'ACTIVE', role: 'ADMIN' }, select: { id: true } }));
  }

  async attendanceOf(eventId: string, userId: string | undefined) {
    return userId ? this.prisma.eventAttendance.findUnique({ where: { eventId_userId: { eventId, userId } } }) : null;
  }

  /** Who may see a private event's details: organizers, anyone attending or waitlisted, and invited addresses. */
  async canSeePrivate(u: AuthUser | undefined, e: Event) {
    if (!u) return false;
    if (await this.isOrganizer(u, e)) return true;
    const a = await this.attendanceOf(e.id, u.id);
    if (a && a.status !== 'CANCELLED') return true;
    return !!(await this.prisma.eventInvite.findFirst({ where: { eventId: e.id, email: u.email, status: { in: ['PENDING', 'ACCEPTED'] } }, select: { id: true } }));
  }

  async requireOrganizer(u: AuthUser, eventId: string) {
    const e = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!e) throw new NotFoundException();
    if (!(await this.isOrganizer(u, e))) throw new ForbiddenException('Only the organizers of this event can do this.');
    return e;
  }

  private registrable(e: Event) {
    if (e.origin !== 'NATIVE') throw new BadRequestException('Registration is handled by the organizer’s own site. Use “I’m attending” instead.');
    if (e.status !== 'PUBLISHED' || e.cancelledAt) throw new BadRequestException('This event is not open for registration.');
    if ((e.endsAt ?? e.startsAt) < new Date()) throw new BadRequestException('This event has ended.');
    if (e.registrationClosesAt && e.registrationClosesAt < new Date()) throw new BadRequestException('Registration has closed.');
  }

  /**
   * Registers a person. The event row is locked for the duration of the transaction, so concurrent
   * registrations can never exceed the capacity; when full, people join the waitlist if it is enabled.
   */
  async register(u: AuthUser, eventId: string, opts: { listed?: boolean; source: 'REGISTRATION' | 'INVITE' | 'ACCESS_CODE'; bypassPrivate?: boolean }, outer?: Tx) {
    const run = async (tx: Tx) => {
      const rows = await tx.$queryRaw<Event[]>`SELECT * FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
      const e = rows[0];
      if (!e) throw new NotFoundException();
      this.registrable(e);
      if (e.visibility === 'PRIVATE' && !opts.bypassPrivate) {
        const invited = await tx.eventInvite.findFirst({ where: { eventId, email: u.email, status: { in: ['PENDING', 'ACCEPTED'] } }, select: { id: true } });
        if (!invited) throw new ForbiddenException('This is a private event. Use your invitation or access code.');
      }
      const existing = await tx.eventAttendance.findUnique({ where: { eventId_userId: { eventId, userId: u.id } } });
      if (existing && existing.status !== 'CANCELLED') return existing;
      const taken = await tx.eventAttendance.count({ where: { eventId, status: { in: ['REGISTERED', 'CHECKED_IN'] } } });
      const full = e.capacity !== null && taken >= e.capacity;
      if (full && !e.waitlistEnabled) throw new ConflictException('This event is full.');
      const listed = opts.listed ?? (await tx.profile.findUnique({ where: { userId: u.id }, select: { listedInGuestLists: true } }))?.listedInGuestLists ?? true;
      const data = { status: full ? 'WAITLISTED' as const : 'REGISTERED' as const, source: opts.source, listed, checkedInAt: null };
      return tx.eventAttendance.upsert({ where: { eventId_userId: { eventId, userId: u.id } }, create: { eventId, userId: u.id, ...data }, update: data });
    };
    const a = outer ? await run(outer) : await this.prisma.$transaction(run);
    await this.confirm(eventId, u, a.status);
    return a;
  }

  /** Cancels a registration and, in the same locked transaction, gives the freed place to the longest-waiting person. */
  async unregister(u: AuthUser, eventId: string) {
    const promoted = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Event[]>`SELECT * FROM "Event" WHERE id = ${eventId} FOR UPDATE`;
      const e = rows[0];
      if (!e) throw new NotFoundException();
      const a = await tx.eventAttendance.findUnique({ where: { eventId_userId: { eventId, userId: u.id } } });
      if (!a || a.status === 'CANCELLED') throw new NotFoundException('You are not registered.');
      await tx.eventAttendance.update({ where: { eventId_userId: { eventId, userId: u.id } }, data: { status: 'CANCELLED' } });
      if (a.status !== 'REGISTERED' && a.status !== 'CHECKED_IN') return null;
      const taken = await tx.eventAttendance.count({ where: { eventId, status: { in: ['REGISTERED', 'CHECKED_IN'] } } });
      if (e.capacity !== null && taken >= e.capacity) return null;
      const next = await tx.eventAttendance.findFirst({ where: { eventId, status: 'WAITLISTED' }, orderBy: { createdAt: 'asc' }, include: { user: { select: { id: true, email: true, displayName: true } } } });
      if (!next) return null;
      await tx.eventAttendance.update({ where: { eventId_userId: { eventId, userId: next.userId } }, data: { status: 'REGISTERED' } });
      return next.user;
    });
    if (promoted) {
      const e = await this.prisma.event.findUniqueOrThrow({ where: { id: eventId } });
      await this.mail.send({ key: `waitlist-promoted:${eventId}:${promoted.id}:${Date.now()}`, type: 'event.waitlist_promoted', to: promoted.email,
        subject: `A place opened up: ${e.title}`, text: `Hello ${promoted.displayName},\n\nA place opened up and you are now registered for ${e.title} (${vilnius(e.startsAt)}, ${e.venueName ?? e.city}).\n\nYour ticket: ${config().WEB_ORIGIN}/events/${e.id}\nCan't come after all? Cancel on the same page so the next person gets your place.\n` });
    }
    return { ok: true, promoted: !!promoted };
  }

  private async confirm(eventId: string, u: AuthUser, status: string) {
    if (status !== 'REGISTERED' && status !== 'WAITLISTED') return;
    const e = await this.prisma.event.findUniqueOrThrow({ where: { id: eventId } });
    await this.mail.send({ key: `registration:${eventId}:${u.id}:${status}`, type: 'event.registration', to: u.email,
      subject: status === 'REGISTERED' ? `You're registered: ${e.title}` : `You're on the waitlist: ${e.title}`,
      text: status === 'REGISTERED'
        ? `Hello ${u.displayName},\n\nYou are registered for ${e.title} on ${vilnius(e.startsAt)} at ${e.venueName ?? e.city}.\n\nYour ticket with the check-in code: ${config().WEB_ORIGIN}/events/${e.id}\n`
        : `Hello ${u.displayName},\n\n${e.title} is full, so you are on the waitlist. If a place opens up you are registered automatically and we email you.\n\n${config().WEB_ORIGIN}/events/${e.id}\n` });
  }

  /** Deletes invitations to addresses that never signed up, 30 days after they expired. */
  async cleanupInvites(now = new Date()) {
    const r = await this.prisma.eventInvite.deleteMany({ where: { userId: null, status: { in: ['PENDING', 'EXPIRED'] }, expiresAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } } });
    return { deleted: r.count };
  }

  /** The check-in code shown as a QR on the attendee's ticket: the user id plus an HMAC that only the server can make. */
  checkinCode(eventId: string, userId: string) {
    return `${userId}.${createHmac('sha256', config().SESSION_SECRET).update(`checkin:${eventId}:${userId}`).digest('base64url').slice(0, 16)}`;
  }

  verifyCheckinCode(eventId: string, code: string): string | null {
    const [userId, mac] = code.trim().split('.');
    if (!userId || !mac) return null;
    const expected = this.checkinCode(eventId, userId).split('.')[1]!;
    const a = Buffer.from(mac), b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b) ? userId : null;
  }
}
