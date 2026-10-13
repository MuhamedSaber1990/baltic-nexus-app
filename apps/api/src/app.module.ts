import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { PrismaModule } from './prisma.service.js';
import { AuditModule } from './common/audit.service.js';
import { QueueModule } from './queue/queue.service.js';
import { MailModule } from './mail/mail.service.js';
import { StorageModule } from './storage/storage.service.js';
import { AuthModule } from './auth/auth.module.js';
import { SessionMiddleware } from './auth/session.service.js';
import { EventsModule } from './events/events.module.js';
import { IdeasModule } from './ideas/ideas.module.js';
import { FeedbackModule } from './feedback/feedback.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { OpsModule } from './ops/retention.js';
import { GovilniusModule } from './govilnius/govilnius.module.js';
import { TrustModule } from './trust/trust.module.js';
import { HealthController } from './health.controller.js';
import { RateLimitModule } from './common/rate-limit.js';
import { RealtimeModule } from './network/realtime.js';
import { NotificationsModule } from './network/notifications.js';
import { NetworkModule } from './network/network.module.js';
import { AiModule } from './ai/ai.module.js';
import { CalendarModule } from './calendar/calendar.module.js';
import { DirectoryModule } from './directory/directory.module.js';
import { ProfilesModule } from './profiles/profiles.module.js';
import { AccountModule } from './account/account.controller.js';
import { ChatModule } from './chat/chat.module.js';

@Module({
  imports: [RateLimitModule, PrismaModule, AuditModule, QueueModule, AiModule, MailModule, StorageModule, AuthModule, EventsModule, IdeasModule, ProfilesModule, DirectoryModule, RealtimeModule, NotificationsModule, NetworkModule, CalendarModule, FeedbackModule, ReportsModule, OpsModule, GovilniusModule, TrustModule, AccountModule, ChatModule],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) { consumer.apply(SessionMiddleware).forRoutes('*path'); }
}
