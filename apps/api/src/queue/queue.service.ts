import { Global, Injectable, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from '../config.js';

type Handler = (data: any) => Promise<unknown>;
const QUEUE = 'baltic-nexus';

/** BullMQ 6 under ESM needs a constructed client; the worker gets its own (blocking) connection. */
function connection() { return new Redis(config().REDIS_URL, { maxRetriesPerRequest: null }); }

/**
 * One BullMQ queue for all background work. Modules register named handlers.
 * Jobs carry record IDs only; handlers must re-check PostgreSQL state before acting.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly log = new Logger('Queue');
  private readonly handlers = new Map<string, Handler>();
  private queue?: Queue;
  private worker?: Worker;

  register(name: string, handler: Handler) { this.handlers.set(name, handler); }

  private lastErrorLog = 0;
  /** Connection errors repeat on every retry; log at most once a minute so logs stay readable. */
  private onError = (err: Error) => {
    if (Date.now() - this.lastErrorLog < 60_000) return;
    this.lastErrorLog = Date.now();
    this.log.error(`Queue connection problem (is Redis running at ${config().REDIS_URL}?): ${err.message}`);
  };

  private ensure() {
    if (config().JOBS_INLINE || this.queue) return;
    this.queue = new Queue(QUEUE, { connection: connection() });
    this.queue.on('error', this.onError);
  }

  startWorker() {
    if (config().JOBS_INLINE || this.worker) return;
    this.ensure();
    this.worker = new Worker(QUEUE, async (job) => {
      const h = this.handlers.get(job.name);
      if (!h) throw new Error(`No handler for job ${job.name}`);
      return h(job.data);
    }, { connection: connection(), concurrency: 4 });
    this.worker.on('failed', (job, err) => this.log.warn(`Job ${job?.name} failed: ${err.message}`));
    this.worker.on('error', this.onError);
  }

  async add(name: string, data: unknown, opts: JobsOptions = {}) {
    if (config().JOBS_INLINE) { await this.handlers.get(name)?.(data); return; }
    this.ensure();
    await this.queue!.add(name, data, { attempts: 5, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 500, removeOnFail: 1000, ...opts });
  }

  /** Repeating job (idempotent by scheduler id). */
  async every(schedulerId: string, name: string, everyMs: number, data: unknown = {}) {
    if (config().JOBS_INLINE || !config().SCHEDULER_ENABLED) return;
    this.ensure();
    await this.queue!.upsertJobScheduler(schedulerId, { every: everyMs }, { name, data });
  }

  async onModuleDestroy() { await this.worker?.close(); await this.queue?.close(); }
}

@Global()
@Module({ providers: [QueueService], exports: [QueueService] })
export class QueueModule {}
