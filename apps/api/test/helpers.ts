import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';

/** Configure the environment, then boot the compiled app (tsc output carries the decorator metadata Nest needs). */
/** Unique per test run, so repeated runs against the same test database never collide. */
export const RUN = Date.now().toString(36);

export async function bootApp() {
  Object.assign(process.env, {
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://bn:bn@localhost:5432/baltic_nexus_test',
    DEMO_MODE: 'true', JOBS_INLINE: 'true', ADMIN_EMAILS: `ops@test.local,ops-${RUN}@test.local`, SCHEDULER_ENABLED: 'false', SMTP_HOST: '', MAIL_DAILY_BUDGET: '1000000', STORAGE_DRIVER: 'local', NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:3000',
    // The support assistant searches help articles by words only in tests, so no model is downloaded.
    CHAT_EMBEDDINGS: process.env.CHAT_EMBEDDINGS ?? 'off',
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


let personaCount = 0;
export async function persona(app: INestApplication, prisma: any, name: string, extra: Record<string, unknown> = {}) {
  const key = `${name}-${RUN}`;
  const email = `${key}@test.local`;
  await prisma.user.upsert({ where: { email }, update: {},
    create: { isDemo: true, email, displayName: key, emailVerifiedAt: new Date(), onboardedAt: new Date(), ...extra } });
  const agent = request.agent(app.getHttpServer());
  // A distinct client address per sign-in, so the sign-in rate limit doesn't throttle test setup.
  await agent.post('/api/auth/dev/login').set('X-Forwarded-For', `203.0.113.${(personaCount++ % 250) + 1}`).send({ email }).expect(201);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  return { agent, user };
}
