import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  DEMO_MODE: bool.default(false),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  API_PORT: z.coerce.number().default(4000),
  SESSION_SECRET: z.string().min(8).default('dev-only-secret'),
  DATABASE_URL: z.string(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().default(1025),
  MAIL_FROM: z.string().default('Baltic Nexus <no-reply@baltic-nexus.local>'),
  STORAGE_DRIVER: z.enum(['s3', 'local']).default('local'),
  S3_ENDPOINT: z.string().default(''),
  S3_REGION: z.string().default('eu-central-1'),
  S3_BUCKET: z.string().default('baltic-nexus-private'),
  S3_ACCESS_KEY: z.string().default(''),
  S3_SECRET_KEY: z.string().default(''),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  MICROSOFT_CLIENT_ID: z.string().default(''),
  MICROSOFT_CLIENT_SECRET: z.string().default(''),
  MICROSOFT_TENANT: z.string().default('common'),
  SCHEDULER_ENABLED: bool.default(true),
  // Run jobs in-process instead of through Redis (tests only).
  JOBS_INLINE: bool.default(false),
});

export type AppConfig = z.infer<typeof schema>;

let cached: AppConfig | undefined;
export function config(): AppConfig {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error('Invalid environment: ' + parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    }
    if (parsed.data.NODE_ENV === 'production' && parsed.data.DEMO_MODE) {
      throw new Error('DEMO_MODE must not be enabled in production');
    }
    cached = parsed.data;
  }
  return cached;
}

/** For tests: forget cached config after changing process.env. */
export function resetConfig() { cached = undefined; }
