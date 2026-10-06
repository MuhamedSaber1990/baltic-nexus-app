import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { config } from './config.js';
import { QueueService } from './queue/queue.service.js';

async function bootstrap() {
  const c = config();
  const app = await NestFactory.create(AppModule, { logger: ['log', 'warn', 'error'] });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.getHttpAdapter().getInstance().set('trust proxy', 'loopback');
  app.enableShutdownHooks();
  app.get(QueueService).startWorker();
  await app.listen(c.API_PORT);
  console.log(`API on http://localhost:${c.API_PORT}/api (demo mode: ${c.DEMO_MODE})`);
}
bootstrap();
