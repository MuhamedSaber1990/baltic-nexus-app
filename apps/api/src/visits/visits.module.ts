import { Module, OnApplicationBootstrap } from '@nestjs/common';
import { VisitsController } from './visits.controller.js';
import { PartnersController } from './partners.controller.js';
import { LinksController } from './links.controller.js';
import { InviteLinkController, StartupInvitationsController } from './invitations.controller.js';
import { VisitAccess } from './visits.access.js';
import { VisitsService } from './visits.service.js';
import { VisitJobs } from './visits.jobs.js';
import { HostInvites, HostsController } from './hosts.controller.js';
import { QueueService } from '../queue/queue.service.js';

@Module({
  controllers: [VisitsController, PartnersController, LinksController, StartupInvitationsController, InviteLinkController, HostsController],
  providers: [VisitAccess, VisitsService, VisitJobs, HostInvites],
  exports: [HostInvites],
})
export class VisitsModule implements OnApplicationBootstrap {
  constructor(private readonly queue: QueueService) {}
  async onApplicationBootstrap() { await this.queue.every('visits-maintenance', 'visits.maintenance', 3600_000); }
}
