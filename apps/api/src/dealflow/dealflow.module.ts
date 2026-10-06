import { Injectable, Module, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { StartupsController } from './startups.controller.js';
import { AdminDealflowController, ClaimController, DiscoveryController, FirmController, InboxController } from './dealflow.controllers.js';
import { DealflowService } from './dealflow.service.js';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { addDays } from '../common/time.js';

/** Removes unanswered pre-profiles 90 days after the invitation; keeps a minimal record only to honor opt-outs. */
@Injectable()
export class ProspectCleanup implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService) {}
  onModuleInit() { this.queue.register('deals.prospect_cleanup', () => this.run()); }
  async run(now = new Date()) {
    const cutoff = addDays(now, -90);
    const stale = await this.prisma.candidateProspect.findMany({ where: { status: { in: ['INVITED', 'UNCLAIMED', 'EXPIRED'] }, invitations: { some: {}, every: { sentAt: { lt: cutoff }, status: { in: ['PENDING', 'EXPIRED'] } } } }, select: { id: true } });
    await this.prisma.candidateProspect.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
    return stale.length;
  }
}

@Module({
  controllers: [StartupsController, DiscoveryController, InboxController, FirmController, AdminDealflowController, ClaimController],
  providers: [DealflowService, ProspectCleanup],
})
export class DealflowModule implements OnApplicationBootstrap {
  constructor(private readonly queue: QueueService) {}
  async onApplicationBootstrap() {
    await this.queue.every('deals-expire', 'deals.expire', 3600_000);
    await this.queue.every('deals-prospect-cleanup', 'deals.prospect_cleanup', 24 * 3600_000);
  }
}
