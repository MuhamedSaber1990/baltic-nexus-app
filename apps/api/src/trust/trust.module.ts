import { Module, OnApplicationBootstrap } from '@nestjs/common';
import { QueueService } from '../queue/queue.service.js';
import { TrustService } from './trust.service.js';
import { TrustAdminController, TrustController } from './trust.controller.js';

/** Organization facts from several sources, trust scores and tiers, rescored daily. */
@Module({ controllers: [TrustController, TrustAdminController], providers: [TrustService], exports: [TrustService] })
export class TrustModule implements OnApplicationBootstrap {
  constructor(private readonly queue: QueueService) {}
  async onApplicationBootstrap() { await this.queue.every('trust-daily', 'trust.daily', 24 * 3600_000); }
}
