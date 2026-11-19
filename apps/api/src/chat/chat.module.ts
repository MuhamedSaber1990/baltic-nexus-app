import { Body, Controller, Delete, Get, HttpException, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { config } from '../config.js';
import { CurrentUser, RequireAdmin, RequireUser, type AuthUser } from '../common/auth.js';
import { AuditService } from '../common/audit.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { tr } from '../common/i18n.js';
import { Limit } from '../common/rate-limit.js';
import { MailService } from '../mail/mail.service.js';
import { ChatLlmService } from './chat-llm.service.js';
import { ChatService, type ChatEvent } from './chat.service.js';
import { EmbeddingService, KnowledgeService } from './knowledge.service.js';
import { AssistantTools } from './tools.js';

const startBody = z.object({ locale: z.enum(['en', 'lt']).default('en') });
const askBody = z.object({ text: z.string().trim().min(1).max(1000) });
const rateBody = z.object({ rating: z.union([z.literal(1), z.literal(-1)]) });

/** The help articles the assistant answers from, as a page anyone can read. */
@Controller('help')
export class HelpController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get()
  articles(@Query('locale') locale: string | undefined, @Res({ passthrough: true }) res: Response) {
    res.setHeader('cache-control', 'public, max-age=300');
    return this.knowledge.articles(locale === 'lt' ? 'lt' : 'en');
  }
}

@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post('conversations')
  @Limit.chatStart()
  start(@CurrentUser() u: AuthUser | undefined, @Body(new ZodPipe(startBody)) b: z.infer<typeof startBody>) {
    if (!config().CHAT_ENABLED) throw new HttpException('The assistant is switched off.', 503);
    return this.chat.start(u, u?.locale ?? b.locale);
  }

  @Get('conversations')
  @UseGuards(RequireUser)
  mine(@CurrentUser() u: AuthUser) { return this.chat.mine(u); }

  @Get('conversations/:id')
  get(@CurrentUser() u: AuthUser | undefined, @Param('id', ParseUUIDPipe) id: string) { return this.chat.history(u, id); }

  @Delete('conversations/:id')
  @UseGuards(RequireUser)
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.chat.remove(u, id); }

  /** Streams the answer as newline-delimited JSON events (meta, tool, token, handoff, done). */
  @Post('conversations/:id/messages')
  @Limit.chatMessage()
  async ask(@CurrentUser() u: AuthUser | undefined, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(askBody)) b: z.infer<typeof askBody>, @Res() res: Response) {
    let open = false;
    const emit = (e: ChatEvent) => {
      if (!open) {
        res.status(200).set({ 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
        res.flushHeaders();
        open = true;
      }
      res.write(JSON.stringify(e) + '\n');
    };
    try {
      await this.chat.answer(u, id, b.text, emit);
    } catch (e) {
      if (!open) throw e; // nothing sent yet: a normal error response
      res.write(JSON.stringify({ type: 'error', message: 'The answer was interrupted. Please try again.' }) + '\n');
    }
    res.end();
  }

  @Post('messages/:id/rating')
  rate(@CurrentUser() u: AuthUser | undefined, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(rateBody)) b: z.infer<typeof rateBody>) {
    return this.chat.rate(u, id, b.rating);
  }
}

// ---------------------------------------------------------------- support tickets

const ticketBody = z.object({
  email: z.string().trim().toLowerCase().email().max(200).optional(),
  subject: z.string().trim().min(3).max(120),
  body: z.string().trim().min(5).max(4000),
  conversationId: z.string().uuid().optional(),
});
const ticketUpdate = z.object({
  status: z.enum(['NEW', 'OPEN', 'RESOLVED']).optional(),
  adminNote: z.string().trim().max(2000).optional(),
  reply: z.string().trim().min(1).max(4000).optional(),
});

@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly chat: ChatService, private readonly audit: AuditService) {}

  async create(u: AuthUser | undefined, b: z.infer<typeof ticketBody>) {
    const email = u?.email ?? b.email;
    if (!email) throw new HttpException('Please give an email address so the team can answer.', 400);
    const locale = u?.locale ?? 'en';
    let transcript = '';
    if (b.conversationId) {
      await this.chat.conversation(u, b.conversationId);
      const msgs = await this.prisma.chatMessage.findMany({ where: { conversationId: b.conversationId }, orderBy: { createdAt: 'desc' }, take: 10, select: { role: true, content: true } });
      transcript = msgs.reverse().map((m) => `${m.role === 'USER' ? 'Person' : 'Assistant'}: ${m.content}`).join('\n\n');
    }
    const t = await this.prisma.supportTicket.create({ data: { userId: u?.id ?? null, email, subject: b.subject, body: b.body, conversationId: b.conversationId ?? null } });
    if (b.conversationId) await this.prisma.chatConversation.update({ where: { id: b.conversationId }, data: { status: 'ESCALATED' } });
    const ref = t.id.slice(0, 8).toUpperCase();
    for (const to of config().ADMIN_EMAILS) {
      await this.mail.send({ key: `support:${t.id}:${to}`, type: 'support.ticket', to, relatedType: 'SupportTicket', relatedId: t.id,
        subject: `[Baltic Nexus support ${ref}] ${b.subject}`,
        text: `From: ${email}${u ? ` (${u.displayName}, signed in)` : ' (visitor)'}\n\n${b.body}\n${transcript ? `\n--- Assistant conversation ---\n${transcript}\n` : ''}\nAnswer it: ${config().WEB_ORIGIN}/admin/support\n` });
    }
    await this.mail.send({ key: `support-received:${t.id}`, type: 'support.received', to: email, relatedType: 'SupportTicket', relatedId: t.id,
      subject: tr(locale, { en: `We received your question (${ref})`, lt: `Gavome jūsų klausimą (${ref})` }),
      text: tr(locale, {
        en: `Hello,\n\nthe Baltic Nexus team received your question "${b.subject}" and will answer by email, usually within two working days.\n\nReference: ${ref}\n`,
        lt: `Sveiki,\n\nBaltic Nexus komanda gavo jūsų klausimą „${b.subject}“ ir atsakys el. paštu, paprastai per dvi darbo dienas.\n\nNuoroda: ${ref}\n`,
      }) });
    return { id: t.id, reference: ref };
  }

  list(status?: string) {
    return this.prisma.supportTicket.findMany({ where: ['NEW', 'OPEN', 'RESOLVED'].includes(status ?? '') ? { status: status as 'NEW' } : {}, orderBy: { createdAt: 'desc' }, take: 200,
      include: { user: { select: { id: true, displayName: true, accountType: true } } } });
  }

  async get(id: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id }, include: { user: { select: { id: true, displayName: true, accountType: true } },
      conversation: { select: { id: true, messages: { orderBy: { createdAt: 'asc' }, select: { role: true, content: true, createdAt: true, rating: true } } } } } });
    if (!t) throw new NotFoundException();
    return t;
  }

  async update(admin: AuthUser, id: string, b: z.infer<typeof ticketUpdate>) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id }, include: { user: { select: { locale: true } } } });
    if (!t) throw new NotFoundException();
    const status = b.status ?? (b.reply && t.status === 'NEW' ? 'OPEN' : t.status);
    const updated = await this.prisma.supportTicket.update({ where: { id }, data: { status, ...(b.adminNote !== undefined ? { adminNote: b.adminNote } : {}),
      resolvedAt: status === 'RESOLVED' ? t.resolvedAt ?? new Date() : null } });
    if (b.reply) {
      const ref = t.id.slice(0, 8).toUpperCase();
      await this.mail.send({ key: `support-reply:${t.id}:${Date.now()}`, type: 'support.reply', to: t.email, relatedType: 'SupportTicket', relatedId: t.id,
        subject: tr(t.user?.locale, { en: `Re: ${t.subject} (${ref})`, lt: `Re: ${t.subject} (${ref})` }),
        text: `${b.reply}\n\n— ${tr(t.user?.locale, { en: 'Baltic Nexus team', lt: 'Baltic Nexus komanda' })}\n` });
    }
    await this.audit.record(`user:${admin.id}`, b.reply ? 'support.reply' : 'support.update', 'SupportTicket', id, { status });
    return updated;
  }
}

@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post('tickets')
  @Limit.report()
  create(@CurrentUser() u: AuthUser | undefined, @Body(new ZodPipe(ticketBody)) b: z.infer<typeof ticketBody>) { return this.support.create(u, b); }
}

// ---------------------------------------------------------------- admin

@Controller('admin')
@UseGuards(RequireAdmin)
export class AdminSupportController {
  constructor(private readonly support: SupportService, private readonly prisma: PrismaService, private readonly knowledge: KnowledgeService, private readonly llm: ChatLlmService) {}

  @Get('support/tickets')
  list(@Query('status') status?: string) { return this.support.list(status); }

  @Get('support/tickets/:id')
  get(@Param('id', ParseUUIDPipe) id: string) { return this.support.get(id); }

  @Patch('support/tickets/:id')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(ticketUpdate)) b: z.infer<typeof ticketUpdate>) { return this.support.update(u, id, b); }

  @Post('chat/reindex')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  reindex() { return this.knowledge.reindex(); }

  /** How well the assistant serves people: answered without a person (deflection), ratings, speed, tools, gaps. */
  @Get('chat/analytics')
  async analytics(@Query('days') daysRaw = '30') {
    const days = Math.min(365, Math.max(1, Number(daysRaw) || 30));
    const since = new Date(Date.now() - days * 86_400_000);
    const [conversations, escalated, answers, questions, rated, fallbacks, latency, toolRows, ticketsByStatus, perDay, unhelpful, knowledge] = await Promise.all([
      this.prisma.chatConversation.count({ where: { startedAt: { gte: since }, messages: { some: {} } } }),
      this.prisma.chatConversation.count({ where: { startedAt: { gte: since }, status: 'ESCALATED' } }),
      this.prisma.chatMessage.count({ where: { createdAt: { gte: since }, role: 'ASSISTANT' } }),
      this.prisma.chatMessage.count({ where: { createdAt: { gte: since }, role: 'USER' } }),
      this.prisma.chatMessage.groupBy({ by: ['rating'], where: { createdAt: { gte: since }, role: 'ASSISTANT', rating: { not: null } }, _count: { _all: true } }),
      this.prisma.chatMessage.count({ where: { createdAt: { gte: since }, role: 'ASSISTANT', fallback: true } }),
      this.prisma.$queryRaw<{ avg: number | null; p90: number | null }[]>`
        SELECT avg("latencyMs")::float AS avg, percentile_cont(0.9) WITHIN GROUP (ORDER BY "latencyMs")::float AS p90
        FROM "ChatMessage" WHERE role = 'ASSISTANT' AND "createdAt" >= ${since} AND "latencyMs" IS NOT NULL`,
      this.prisma.$queryRaw<{ name: string; n: bigint }[]>`
        SELECT t.name, count(*)::bigint AS n FROM "ChatMessage" m, jsonb_array_elements_text(m."toolCalls") AS t(name)
        WHERE m."createdAt" >= ${since} AND m."toolCalls" IS NOT NULL GROUP BY t.name ORDER BY n DESC`,
      this.prisma.supportTicket.groupBy({ by: ['status'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.$queryRaw<{ day: string; conversations: bigint; questions: bigint }[]>`
        SELECT to_char(date_trunc('day', m."createdAt" AT TIME ZONE 'Europe/Vilnius'), 'YYYY-MM-DD') AS day,
               count(DISTINCT m."conversationId")::bigint AS conversations, count(*) FILTER (WHERE m.role = 'USER')::bigint AS questions
        FROM "ChatMessage" m WHERE m."createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
      this.prisma.chatMessage.findMany({ where: { createdAt: { gte: since }, role: 'ASSISTANT', OR: [{ rating: -1 }, { fallback: true }] }, orderBy: { createdAt: 'desc' }, take: 15,
        select: { id: true, content: true, rating: true, fallback: true, createdAt: true, conversationId: true } }),
      this.knowledge.stats(),
    ]);
    const up = rated.find((r) => r.rating === 1)?._count._all ?? 0;
    const down = rated.find((r) => r.rating === -1)?._count._all ?? 0;
    // The question each unhelpful answer replied to.
    const asked = await Promise.all(unhelpful.map((m) => this.prisma.chatMessage.findFirst({ where: { conversationId: m.conversationId, role: 'USER', createdAt: { lte: m.createdAt } }, orderBy: { createdAt: 'desc' }, select: { content: true } })));
    return {
      days, conversations, questions, answers, escalated,
      deflectionRate: conversations ? 1 - escalated / conversations : null,
      ratings: { up, down, satisfaction: up + down ? up / (up + down) : null },
      fallbackRate: answers ? fallbacks / answers : null,
      latencyMs: { avg: latency[0]?.avg ?? null, p90: latency[0]?.p90 ?? null },
      tools: toolRows.map((r) => ({ name: r.name, count: Number(r.n) })),
      tickets: Object.fromEntries(ticketsByStatus.map((t) => [t.status, t._count._all])),
      perDay: perDay.map((d) => ({ day: d.day, conversations: Number(d.conversations), questions: Number(d.questions) })),
      needsAttention: unhelpful.map((m, i) => ({ question: asked[i]?.content ?? '', answer: m.content.slice(0, 400), rating: m.rating, fallback: m.fallback, at: m.createdAt })),
      knowledge, model: { name: config().CHAT_MODEL, available: this.llm.available() },
    };
  }
}

@Module({
  controllers: [HelpController, ChatController, SupportController, AdminSupportController],
  providers: [ChatService, ChatLlmService, KnowledgeService, EmbeddingService, AssistantTools, SupportService],
  exports: [KnowledgeService],
})
export class ChatModule {}
