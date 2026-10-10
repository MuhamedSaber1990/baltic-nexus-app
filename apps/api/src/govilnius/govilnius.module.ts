import { Module } from '@nestjs/common';
import { VisitsController } from './visits.controller.js';
import { VipController } from './vip.controller.js';
import { GovDataController } from './data.controller.js';
import { GovUsersController } from './users.controller.js';
import { GovTemplatesController } from './templates.controller.js';

/** The Go Vilnius visit manager: visits and agendas, the visitor's link, templates, RFIs, Data Hub, feedback and staff levels. */
@Module({ controllers: [VisitsController, VipController, GovDataController, GovUsersController, GovTemplatesController] })
export class GovilniusModule {}
