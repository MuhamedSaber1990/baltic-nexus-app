import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';

/** Configure the environment, then boot the compiled app (tsc output carries the decorator metadata Nest needs). */
export async function bootApp() {
  Object.assign(process.env, {
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://bn:bn@localhost:5432/baltic_nexus_test',
    DEMO_MODE: 'true', JOBS_INLINE: 'true', ADMIN_EMAILS: 'ops@test.local', SCHEDULER_ENABLED: 'false', SMTP_HOST: '', STORAGE_DRIVER: 'local', NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:3000',
  });
  const { resetConfig } = await import('../dist/config.js');
  resetConfig();
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../dist/app.module.js');
  const cookieParser = (await import('cookie-parser')).default;
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  // Same proxy trust as production (set the same way as main.ts), so tests can set the client address with X-Forwarded-For.
  app.set('trust proxy', 1);
  await app.init();
  const { PrismaService } = await import('../dist/prisma.service.js');
  return { app, prisma: app.get(PrismaService) as any };
}

/** Unique per test run, so repeated runs against the same test database never collide. */
export const RUN = Date.now().toString(36);

export async function persona(app: INestApplication, prisma: any, name: string, extra: Record<string, unknown> = {}) {
  const key = `${name}-${RUN}`;
  await prisma.user.upsert({ where: { authProvider_providerSubject: { authProvider: 'DEMO', providerSubject: key } }, update: {},
    create: { authProvider: 'DEMO', providerSubject: key, email: `${key}@test.local`, displayName: key, emailVerifiedAt: new Date(), ...extra } });
  const agent = request.agent(app.getHttpServer());
  await agent.post('/api/auth/demo').send({ persona: key }).expect(201);
  const user = await prisma.user.findUniqueOrThrow({ where: { authProvider_providerSubject: { authProvider: 'DEMO', providerSubject: key } } });
  return { agent, user };
}
