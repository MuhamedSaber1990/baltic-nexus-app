import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, OnModuleInit, Param, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { StorageService } from '../storage/storage.service.js';
import { QueueService } from '../queue/queue.service.js';
import { MailService } from '../mail/mail.service.js';
import { RealtimeService } from './realtime.js';
import { ConnectionPolicy } from './connections.js';
import { config } from '../config.js';

const MAX_FILE = 15 * 1024 * 1024;
const NOTIFY_AFTER_MS = 10 * 60_000;
const EMAIL_GAP_MS = 6 * 3600_000;

/** Allowed attachments, checked by their first bytes rather than the name or the type the browser claims. */
const FILE_TYPES: { mime: string; ext: string[]; magic: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', ext: ['pdf'], magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/png', ext: ['png'], magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: ['jpg', 'jpeg'], magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: ['docx'], magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
  { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: ['xlsx'], magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
  { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: ['pptx'], magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
];

const sendBody = z.object({ body: z.string().trim().max(4000).default('') });

@Injectable()
export class ChatNotifier implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly queue: QueueService) {}
  onModuleInit() { this.queue.register('chat.notify', (d: { conversationId: string; userId: string }) => this.run(d.conversationId, d.userId)); }

  /** Queues a check that emails the recipient if the message is still unread ten minutes later. */
  async schedule(conversationId: string, userId: string) {
    await this.queue.add('chat.notify', { conversationId, userId }, { delay: NOTIFY_AFTER_MS, jobId: `chat-${conversationId}-${userId}-${Math.floor(Date.now() / EMAIL_GAP_MS)}` });
  }

  /** Emails at most once every six hours per conversation, without the message text. */
  async run(conversationId: string, userId: string) {
    const m = await this.prisma.conversationMember.findUnique({ where: { conversationId_userId: { conversationId, userId } }, include: { user: { select: { email: true, displayName: true, status: true } } } });
    if (!m || m.user.status !== 'ACTIVE') return;
    if (m.emailNotifiedAt && Date.now() - m.emailNotifiedAt.getTime() < EMAIL_GAP_MS) return;
    const unread = await this.prisma.message.findMany({ where: { conversationId, senderId: { not: userId }, createdAt: { gt: m.lastReadAt }, deletedAt: null }, include: { sender: { select: { displayName: true } } }, orderBy: { createdAt: 'asc' } });
    if (!unread.length) return;
    await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId, userId } }, data: { emailNotifiedAt: new Date() } });
    const from = unread[0]!.sender.displayName;
    await this.mail.send({ key: `chat:${conversationId}:${userId}:${unread.at(-1)!.id}`, type: 'chat.unread', to: m.user.email,
      subject: `New message${unread.length > 1 ? 's' : ''} from ${from} on Baltic Nexus`,
      text: `Hello ${m.user.displayName},\n\n${from} sent you ${unread.length === 1 ? 'a message' : `${unread.length} messages`}. Read and reply: ${config().WEB_ORIGIN}/messages/${conversationId}\n` });
  }
}

@Controller('conversations')
@UseGuards(RequireUser)
export class MessagesController {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly realtime: RealtimeService,
    private readonly policy: ConnectionPolicy, private readonly notifier: ChatNotifier) {}

  private async member(u: AuthUser, id: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id }, include: { members: { include: { user: { select: { id: true, displayName: true, accountType: true, status: true, profile: { select: { headline: true } } } } } } } });
    const me = conv?.members.find((m) => m.userId === u.id);
    if (!conv || !me) throw new NotFoundException();
    const other = conv.members.find((m) => m.userId !== u.id)!;
    return { conv, me, other };
  }

  /** Whether the two people may still message: connected, not blocked, other account active. */
  private async canSend(me: string, other: { userId: string; user: { status: string } }) {
    return other.user.status === 'ACTIVE' && (await this.policy.connected(me, other.userId)) && !(await this.policy.blocked(me, other.userId));
  }

  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.conversationMember.findMany({ where: { userId: u.id }, orderBy: { conversation: { lastMessageAt: 'desc' } }, take: 100,
      include: { conversation: { include: { members: { where: { userId: { not: u.id } }, include: { user: { select: { id: true, displayName: true, accountType: true } } } },
        messages: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 1, select: { body: true, senderId: true, createdAt: true, attachments: { select: { id: true } } } } } } } });
    const unread = await this.prisma.$queryRaw<{ conversationId: string; n: bigint }[]>`
      SELECT m."conversationId", count(*)::bigint AS n FROM "Message" m
      JOIN "ConversationMember" cm ON cm."conversationId" = m."conversationId" AND cm."userId" = ${u.id}
      WHERE m."senderId" <> ${u.id} AND m."createdAt" > cm."lastReadAt" AND m."deletedAt" IS NULL GROUP BY m."conversationId"`;
    const count = new Map(unread.map((r) => [r.conversationId, Number(r.n)]));
    return rows.map((r) => {
      const last = r.conversation.messages[0];
      return { id: r.conversationId, person: r.conversation.members[0]?.user, lastMessageAt: r.conversation.lastMessageAt, unread: count.get(r.conversationId) ?? 0,
        last: last ? { mine: last.senderId === u.id, text: last.body || (last.attachments.length ? 'Sent a file' : ''), at: last.createdAt } : null };
    });
  }

  @Get(':id')
  async thread(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('before') before?: string) {
    const { conv, other } = await this.member(u, id);
    const messages = await this.prisma.message.findMany({ where: { conversationId: id, deletedAt: null, ...(before ? { createdAt: { lt: new Date(before) } } : {}) },
      orderBy: { createdAt: 'desc' }, take: 50, include: { attachments: { select: { id: true, filename: true, mimeType: true, sizeBytes: true } } } });
    return {
      id: conv.id, person: other.user, otherLastReadAt: other.lastReadAt, canSend: await this.canSend(u.id, other),
      messages: messages.reverse().map((m) => ({ id: m.id, mine: m.senderId === u.id, body: m.body, createdAt: m.createdAt, attachments: m.attachments })),
    };
  }

  @Post(':id/messages')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE } }))
  async send(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() raw: unknown, @UploadedFile() file?: Express.Multer.File) {
    const b = sendBody.parse(raw ?? {});
    const { other } = await this.member(u, id);
    if (!(await this.canSend(u.id, other))) throw new ForbiddenException('You can only message people you are connected with.');
    if (!b.body && !file) throw new BadRequestException('Write a message or attach a file.');
    let attachment: { storageKey: string; filename: string; mimeType: string; sizeBytes: number } | undefined;
    if (file) {
      const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
      const t = FILE_TYPES.find((f) => f.ext.includes(ext) && f.magic(file.buffer));
      if (!t) throw new BadRequestException('Send PDF, PNG, JPEG, Word, Excel or PowerPoint files up to 15 MB.');
      attachment = { storageKey: await this.storage.put(`chat/${id}`, file.buffer, t.mime), filename: file.originalname.replace(/[\r\n"]/g, '').slice(0, 200), mimeType: t.mime, sizeBytes: file.size };
    }
    const now = new Date();
    const msg = await this.prisma.$transaction(async (tx) => {
      const m = await tx.message.create({ data: { conversationId: id, senderId: u.id, body: b.body, createdAt: now, ...(attachment ? { attachments: { create: attachment } } : {}) },
        include: { attachments: { select: { id: true, filename: true, mimeType: true, sizeBytes: true } } } });
      await tx.conversation.update({ where: { id }, data: { lastMessageAt: now } });
      await tx.conversationMember.update({ where: { conversationId_userId: { conversationId: id, userId: u.id } }, data: { lastReadAt: now } });
      return m;
    });
    this.realtime.publish(other.userId, { type: 'message', conversationId: id, messageId: msg.id, senderId: u.id });
    this.realtime.publish(u.id, { type: 'message', conversationId: id, messageId: msg.id, senderId: u.id });
    await this.notifier.schedule(id, other.userId);
    return { id: msg.id, mine: true, body: msg.body, createdAt: msg.createdAt, attachments: msg.attachments };
  }

  @Post(':id/read')
  async read(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const { other } = await this.member(u, id);
    await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId: id, userId: u.id } }, data: { lastReadAt: new Date() } });
    this.realtime.publish(other.userId, { type: 'read', conversationId: id, userId: u.id });
    this.realtime.publish(u.id, { type: 'read', conversationId: id, userId: u.id });
    return { ok: true };
  }

  /** Meetings between the two members, shown inline in the conversation at the time they were proposed. */
  @Get(':id/meetings')
  async meetings(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const { other } = await this.member(u, id);
    const rows = await this.prisma.meeting.findMany({ where: { OR: [{ organizerId: u.id, inviteeId: other.userId }, { organizerId: other.userId, inviteeId: u.id }] }, orderBy: { createdAt: 'asc' }, take: 200 });
    return rows.map((m) => ({ id: m.id, startsAt: m.startsAt, endsAt: m.endsAt, mode: m.mode, location: m.location, onlineUrl: m.onlineUrl, note: m.note, status: m.status,
      createdAt: m.createdAt, respondedAt: m.respondedAt, mine: m.organizerId === u.id, cancelledByMe: m.cancelledById === u.id }));
  }

  /** A two-minute download link, only for members of the conversation. */
  @Get(':id/attachments/:attachmentId')
  async attachment(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('attachmentId') attachmentId: string) {
    await this.member(u, id);
    const a = await this.prisma.messageAttachment.findFirst({ where: { id: attachmentId, message: { conversationId: id, deletedAt: null } } });
    if (!a) throw new NotFoundException();
    return { url: await this.storage.downloadUrl(a.storageKey, a.filename, a.mimeType) };
  }
}
