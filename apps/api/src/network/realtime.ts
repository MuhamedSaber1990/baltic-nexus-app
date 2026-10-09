import { Controller, Global, Injectable, Module, Sse, UseGuards, type MessageEvent } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { Observable } from 'rxjs';
import { PrismaService } from '../prisma.service.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';

export type RealtimeEvent =
  | { type: 'message'; conversationId: string; messageId: string; senderId: string }
  | { type: 'read'; conversationId: string; userId: string }
  | { type: 'notification'; id: string; title: string; link: string | null }
  | { type: 'connection'; connectionId: string; status: string }
  | { type: 'meeting'; meetingId: string; status: string };

/**
 * Pushes small "something changed" events to a person's open browser tabs. Payloads carry ids only; the
 * page then fetches what it needs through the normal, permission-checked API. Events live in memory,
 * which is right for the single API instance this deployment runs.
 */
@Injectable()
export class RealtimeService {
  private readonly bus = new EventEmitter().setMaxListeners(0);
  publish(userId: string, event: RealtimeEvent) { this.bus.emit(userId, event); }
  subscribe(userId: string, fn: (e: RealtimeEvent) => void) { this.bus.on(userId, fn); return () => { this.bus.off(userId, fn); }; }
}

/** Unread messages and notifications for the header badges. */
@Injectable()
export class UnreadService {
  constructor(private readonly prisma: PrismaService) {}
  async counts(userId: string) {
    const [rows, notifications] = await Promise.all([
      this.prisma.$queryRaw<{ n: bigint }[]>`
        SELECT count(*)::bigint AS n FROM "Message" m
        JOIN "ConversationMember" cm ON cm."conversationId" = m."conversationId" AND cm."userId" = ${userId}
        WHERE m."senderId" <> ${userId} AND m."createdAt" > cm."lastReadAt" AND m."deletedAt" IS NULL`,
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { messages: Number(rows[0]?.n ?? 0), notifications };
  }
}

@Controller('realtime')
export class RealtimeController {
  constructor(private readonly realtime: RealtimeService) {}

  /** Server-sent events for the signed-in user. A comment line every 25 s keeps proxies from closing the stream. */
  @Sse('stream')
  @UseGuards(RequireUser)
  stream(@CurrentUser() u: AuthUser): Observable<MessageEvent> {
    return new Observable<MessageEvent>((sub) => {
      sub.next({ type: 'ready', data: { ok: true } });
      const off = this.realtime.subscribe(u.id, (e) => sub.next({ type: e.type, data: e }));
      const beat = setInterval(() => sub.next({ type: 'ping', data: {} }), 25_000);
      return () => { off(); clearInterval(beat); };
    });
  }
}

@Global()
@Module({ providers: [RealtimeService, UnreadService], controllers: [RealtimeController], exports: [RealtimeService, UnreadService] })
export class RealtimeModule {}
