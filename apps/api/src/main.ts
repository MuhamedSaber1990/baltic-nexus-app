import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { config } from './config.js';
import { QueueService } from './queue/queue.service.js';

const http = new Logger('HTTP');

/** One line per request: method, path (without query string), status, duration. Health checks are skipped. */
function requestLog(req: Request, res: Response, next: NextFunction) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    if (req.path.startsWith('/api/health')) return;
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    http.log(`${req.method} ${req.path} ${res.statusCode} ${ms.toFixed(0)}ms`);
  });
  next();
}

async function bootstrap() {
  const c = config();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['log', 'warn', 'error'], bodyParser: true });
  app.setGlobalPrefix('api');
  // The API only serves JSON and files; a strict policy is safe.
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cookieParser());
  app.use(requestLog);
  app.useBodyParser('json', { limit: '1mb' });
  // Correct client IPs behind Caddy for rate limits and logs.
  app.set('trust proxy', c.TRUST_PROXY);
  // In production the browser calls the API directly; only the web app's origin may send credentials.
  if (c.PUBLIC_API_ORIGIN) app.enableCors({ origin: c.WEB_ORIGIN, credentials: true, maxAge: 600 });
  app.enableShutdownHooks();
  if (c.WORKER_ENABLED) app.get(QueueService).startWorker();
  await app.listen(c.API_PORT);
  console.log(`API on http://localhost:${c.API_PORT}/api (demo mode: ${c.DEMO_MODE}, worker: ${c.WORKER_ENABLED})`);
}
bootstrap();
