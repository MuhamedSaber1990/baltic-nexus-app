import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  DEMO_MODE: bool.default(false),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  // Public address of this API when browsers call it directly (production: https://api.<domain>).
  // Empty means the web app proxies /api on its own origin (local development).
  PUBLIC_API_ORIGIN: z.string().default(''),
  // Cookie domain shared by the web app and the API in production (e.g. balticnexus.dpdns.org). Empty = host-only.
  COOKIE_DOMAIN: z.string().default(''),
  // Slug of the organization that runs visits (see govilnius/host.ts).
  HOST_ORG_SLUG: z.string().default('visit-host'),
  API_PORT: z.coerce.number().default(4000),
  SESSION_SECRET: z.string().min(8).default('dev-only-secret'),
  DATABASE_URL: z.string(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().default(1025),
  // Authenticated SMTP for a real provider (e.g. Resend: smtp.resend.com, port 465, user "resend", password = API key).
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  /** Emails per rolling 24 hours. Gmail allows about 500 for a normal account; keep a margin. */
  MAIL_DAILY_BUDGET: z.coerce.number().int().min(10).default(450),
  SMTP_SECURE: bool.default(false),
  MAIL_FROM: z.string().default('Baltic Nexus <no-reply@baltic-nexus.local>'),
  STORAGE_DRIVER: z.enum(['s3', 'local']).default('local'),
  S3_ENDPOINT: z.string().default(''),
  S3_REGION: z.string().default('eu-central-1'),
  S3_BUCKET: z.string().default('baltic-nexus-private'),
  S3_ACCESS_KEY: z.string().default(''),
  S3_SECRET_KEY: z.string().default(''),
  SCHEDULER_ENABLED: bool.default(true),
  /** How often due event sources are fetched, and how often stuck emails are queued again. A host whose database sleeps when idle sets both higher. */
  EVENTS_TICK_MINUTES: z.coerce.number().int().min(1).default(15),
  MAIL_SWEEP_MINUTES: z.coerce.number().int().min(1).default(5),
  // Run jobs in-process instead of through Redis (tests only).
  JOBS_INLINE: bool.default(false),
  // Run the background worker in this process. Turn off to run API-only replicas.
  WORKER_ENABLED: bool.default(true),
  // Verified emails that become platform admins when they sign in (comma-separated).
  ADMIN_EMAILS: z.string().default('').transform((s) => s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)),
  // Number of reverse proxies in front of the API (Caddy = 1). Needed for correct client IPs in rate limits and logs.
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  RATE_LIMIT_ENABLED: bool.default(true),
  /** Groq (free tier) gives a second opinion on duplicates and match explanations. Empty key = off. */
  GROQ_API_KEY: z.string().default(''),
  GROQ_MODEL: z.string().default('openai/gpt-oss-20b'),
  GROQ_BASE_URL: z.string().url().default('https://api.groq.com/openai/v1'),
  GROQ_DAILY_BUDGET: z.coerce.number().int().min(0).default(800),
  /** Support assistant: answers from the help articles, with read-only lookups for signed-in people. Uses the Groq key above. */
  CHAT_ENABLED: bool.default(true),
  CHAT_MODEL: z.string().default('openai/gpt-oss-120b'),
  /** Model answers per day; past it the assistant quotes the help articles without the model. */
  CHAT_DAILY_BUDGET: z.coerce.number().int().min(0).default(1500),
  /** "local" ranks articles by meaning as well as by words (a small multilingual model on this server); "off" uses words only. */
  CHAT_EMBEDDINGS: z.enum(['local', 'off']).default('local'),
  /** Where the embedding model is downloaded to and kept. Empty = the library's default cache. */
  CHAT_MODEL_CACHE: z.string().default(''),
});

export type AppConfig = z.infer<typeof schema>;

let cached: AppConfig | undefined;
export function config(): AppConfig {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error('Invalid environment: ' + parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    }
    if (parsed.data.NODE_ENV === 'production') {
      if (parsed.data.DEMO_MODE) throw new Error('DEMO_MODE must not be enabled in production');
      if (parsed.data.SESSION_SECRET.length < 32 || /change-me|dev-only/.test(parsed.data.SESSION_SECRET)) {
        throw new Error('Set SESSION_SECRET to a random string of at least 32 characters in production');
      }
    }
    cached = parsed.data;
  }
  return cached;
}

/** Where browsers reach the API: its own public origin in production, the web app's /api proxy in development. */
export function apiOrigin(): string { return config().PUBLIC_API_ORIGIN || config().WEB_ORIGIN; }

/** For tests: forget cached config after changing process.env. */
export function resetConfig() { cached = undefined; }
