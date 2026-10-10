import { Module } from '@nestjs/common';
import { VisitsController } from './visits.controller.js';
import { MyVisitsController, VipController } from './vip.controller.js';
import { VisitAccessService } from './visit-access.js';
import { VisitsService } from './visits.service.js';
import { GovDataController } from './data.controller.js';
import { GovUsersController } from './users.controller.js';
import { GovTemplatesController } from './templates.controller.js';

/** The Go Vilnius visit manager: visits and agendas, the visitor's link, templates, RFIs, Data Hub, feedback and staff levels. */
@Module({
  controllers: [VisitsController, VipController, MyVisitsController, GovDataController, GovUsersController, GovTemplatesController],
  providers: [VisitAccessService, VisitsService],
  exports: [VisitAccessService],
})
export class GovilniusModule {}
