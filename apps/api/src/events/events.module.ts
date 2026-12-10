import { Module, OnApplicationBootstrap } from '@nestjs/common';
import { EventsController, InterestsController } from './events.controller.js';
import { EventsAdminController } from './events.admin.controller.js';
import { IngestionService } from './ingestion.service.js';
import { DigestService } from './digest.service.js';
import { QueueService } from '../queue/queue.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { EventPlatformController } from './platform.controller.js';
import { EventPlatformService } from './platform.service.js';
import { AiDedupJob } from './ai-dedup.js';
import { config } from '../config.js';
import { EventImportController, EventImportSaveController } from './import-url.js';

@Module({ imports: [AuthModule], controllers: [EventImportController, EventImportSaveController, EventsController, InterestsController, EventsAdminController, EventPlatformController], providers: [IngestionService, DigestService, EventPlatformService, AiDedupJob], exports: [IngestionService, EventPlatformService] })
export class EventsModule implements OnApplicationBootstrap {
  constructor(private readonly queue: QueueService, private readonly platform: EventPlatformService) {}
  async onApplicationBootstrap() {
    this.queue.register('events.invite_cleanup', () => this.platform.cleanupInvites());
    await this.queue.every('events-invite-cleanup', 'events.invite_cleanup', 24 * 3600_000);
    await this.queue.every('events-tick', 'events.tick', config().EVENTS_TICK_MINUTES * 60_000);
    await this.queue.every('events-digest', 'events.digest', 6 * 3600_000);
  }
}
