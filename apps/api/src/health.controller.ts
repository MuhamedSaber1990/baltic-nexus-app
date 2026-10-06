import { Controller, Get } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { config } from './config.js';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}
  @Get()
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { ok: true, demoMode: config().DEMO_MODE, storage: config().STORAGE_DRIVER, email: config().SMTP_HOST ? 'smtp' : 'log' };
  }
}
