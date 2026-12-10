import { Controller, Get } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { config } from './config.js';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}
  /** For a host's own check every few seconds: the process is up. It does not ask the database, so a database that sleeps when idle can sleep. */
  @Get('live')
  live() { return { ok: true }; }
  @Get()
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { ok: true, demoMode: config().DEMO_MODE, storage: config().STORAGE_DRIVER, email: config().SMTP_HOST ? 'smtp' : 'log' };
  }
}
