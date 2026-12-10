import { afterEach, describe, expect, it } from 'vitest';
import { config, resetConfig } from '../src/config.js';

const KEYS = ['EVENTS_TICK_MINUTES', 'MAIL_SWEEP_MINUTES'] as const;
const before = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

function load(env: Record<string, string>) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, { DATABASE_URL: 'postgresql://x', ...env });
  resetConfig();
  return config();
}

describe('settings for a small host', () => {
  afterEach(() => {
    for (const k of KEYS) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; }
    resetConfig();
  });

  it('keeps the job intervals of the thesis by default and lets a host slow them down', () => {
    expect(load({})).toMatchObject({ EVENTS_TICK_MINUTES: 15, MAIL_SWEEP_MINUTES: 5 });
    expect(load({ EVENTS_TICK_MINUTES: '60', MAIL_SWEEP_MINUTES: '60' })).toMatchObject({ EVENTS_TICK_MINUTES: 60, MAIL_SWEEP_MINUTES: 60 });
    expect(() => load({ EVENTS_TICK_MINUTES: '0' })).toThrow(/EVENTS_TICK_MINUTES/);
  });

  it('answers the liveness check without touching the database', async () => {
    const { HealthController } = await import('../dist/health.controller.js');
    const prisma = { $queryRaw: () => { throw new Error('the database must not be asked'); } };
    expect(new HealthController(prisma as never).live()).toEqual({ ok: true });
  });
});
