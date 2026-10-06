import { Module, OnApplicationBootstrap } from '@nestjs/common';
import { EventsController, InterestsController } from './events.controller.js';
import { EventsAdminController } from './events.admin.controller.js';
import { IngestionService } from './ingestion.service.js';
import { DigestService } from './digest.service.js';
import { QueueService } from '../queue/queue.service.js';

@Module({ controllers: [EventsController, InterestsController, EventsAdminController], providers: [IngestionService, DigestService], exports: [IngestionService] })
export class EventsModule implements OnApplicationBootstrap {
  constructor(private readonly queue: QueueService) {}
  async onApplicationBootstrap() {
    await this.queue.every('events-tick', 'events.tick', 15 * 60_000);
    await this.queue.every('events-digest', 'events.digest', 6 * 3600_000);
  }
}
