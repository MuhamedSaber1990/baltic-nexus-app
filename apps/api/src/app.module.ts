import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { PrismaModule } from './prisma.service.js';
import { AuditModule } from './common/audit.service.js';
import { QueueModule } from './queue/queue.service.js';
import { MailModule } from './mail/mail.service.js';
import { StorageModule } from './storage/storage.service.js';
import { AuthModule } from './auth/auth.module.js';
import { SessionMiddleware } from './auth/session.service.js';
import { EventsModule } from './events/events.module.js';
import { VisitsModule } from './visits/visits.module.js';
import { DealflowModule } from './dealflow/dealflow.module.js';
import { HealthController } from './health.controller.js';
import { RateLimitModule } from './common/rate-limit.js';
import { AccountModule } from './account/account.controller.js';

@Module({
  imports: [RateLimitModule, PrismaModule, AuditModule, QueueModule, MailModule, StorageModule, AuthModule, EventsModule, VisitsModule, DealflowModule, AccountModule],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) { consumer.apply(SessionMiddleware).forRoutes('*path'); }
}
