import { Injectable, OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { GroqService } from '../ai/groq.service.js';
import { IngestionService } from './ingestion.service.js';
import type { Event } from '../generated/prisma/client.js';

const verdict = z.object({ same_event: z.boolean(), confidence: z.number().min(0).max(1), reason: z.string().max(200) });

/** Both signals must agree before a pair merges without an admin. */
export const AUTO_MERGE_SCORE = 0.8;
export const AUTO_MERGE_CONFIDENCE = 0.9;

const vilnius = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vilnius', dateStyle: 'short', timeStyle: 'short' }).format(d);
/** Public listing fields only. */
const describe = (e: Event) => ({ title: e.title, start: vilnius(e.startsAt), end: e.endsAt ? vilnius(e.endsAt) : null, venue: e.venueName, organizer: e.organizerName, city: e.city, about: (e.summary ?? '').slice(0, 500) });

/** Asks the model whether a borderline duplicate pair is the same event, and records its verdict for admins. */
@Injectable()
export class AiDedupJob implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService, private readonly groq: GroqService, private readonly ingestion: IngestionService) {}

  onModuleInit() { this.queue.register('ai.dedup', (d: { candidateId: string }) => this.run(d.candidateId).then(() => undefined)); }

  async request(candidateId: string) {
    if (this.groq.enabled()) await this.queue.add('ai.dedup', { candidateId }, { jobId: `dedup-${candidateId}`, attempts: 1 });
  }

  async run(candidateId: string) {
    const c = await this.prisma.duplicateCandidate.findUnique({ where: { id: candidateId } });
    if (!c || c.status !== 'PENDING') return null;
    const [a, b] = await Promise.all([this.prisma.event.findUnique({ where: { id: c.eventAId } }), this.prisma.event.findUnique({ where: { id: c.eventBId } })]);
    if (!a || !b) return null;
    const input = { a: describe(a), b: describe(b) };
    const v = await this.groq.ask('dedup', input, {
      system: 'You check event listings for duplicates. Two listings are the same event if they describe one occasion at the same time and place, even with different wording or languages. Reply with JSON only: {"same_event": boolean, "confidence": number 0..1, "reason": short reason}.',
      user: JSON.stringify(input),
    }, verdict);
    if (!v) return null;
    await this.prisma.duplicateCandidate.update({ where: { id: candidateId }, data: {
      aiVerdict: v.confidence < 0.6 ? 'UNSURE' : v.same_event ? 'SAME' : 'DIFFERENT', aiConfidence: v.confidence, aiReason: v.reason, aiModel: 'groq', aiAt: new Date() } });
    const native = a.origin === 'NATIVE' || b.origin === 'NATIVE';
    if (!native && v.same_event && v.confidence >= AUTO_MERGE_CONFIDENCE && c.score >= AUTO_MERGE_SCORE) {
      const [keep, drop] = a.createdAt <= b.createdAt ? [a, b] : [b, a];
      await this.ingestion.merge(keep.id, drop.id, 'system:ai-dedup', candidateId);
      return 'merged';
    }
    return 'recorded';
  }
}
