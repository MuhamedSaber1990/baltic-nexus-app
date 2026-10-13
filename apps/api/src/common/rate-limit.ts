import { ExecutionContext, Injectable, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { config } from '../config.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Per-route limits for endpoints that are public or easy to abuse. Counted per client IP. */
export const Limit = {
  signIn: () => Throttle({ default: { limit: 20, ttl: MINUTE } }),
  codeRequest: () => Throttle({ default: { limit: 5, ttl: 10 * MINUTE } }),
  codeVerify: () => Throttle({ default: { limit: 10, ttl: 10 * MINUTE } }),
  login: () => Throttle({ default: { limit: 10, ttl: MINUTE } }),
  submission: () => Throttle({ default: { limit: 5, ttl: HOUR } }),
  report: () => Throttle({ default: { limit: 10, ttl: HOUR } }),
  introRequest: () => Throttle({ default: { limit: 20, ttl: HOUR } }),
  /** Token links (partner, guest, invitation, claim): generous for real use, slow for guessing. */
  tokenLink: () => Throttle({ default: { limit: 60, ttl: MINUTE } }),
  /** Support assistant: a conversation per few minutes, and a question every few seconds on average. */
  chatStart: () => Throttle({ default: { limit: 20, ttl: HOUR } }),
  chatMessage: () => Throttle({ default: { limit: 12, ttl: MINUTE } }),
};

/** Can be switched off with RATE_LIMIT_ENABLED=false (for example in load tests). */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async shouldSkip(context: ExecutionContext): Promise<boolean> {
    return !config().RATE_LIMIT_ENABLED || super.shouldSkip(context);
  }
}

/**
 * Global limit of 300 requests per minute per IP. Counters live in memory, which is correct
 * for the single API instance this deployment runs.
 */
@Module({
  imports: [ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: MINUTE, limit: 300 }], errorMessage: 'Too many requests. Please slow down and try again shortly.' })],
  providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
})
export class RateLimitModule {}
