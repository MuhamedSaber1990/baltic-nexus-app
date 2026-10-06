import { Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

type Db = Pick<PrismaService, 'auditEvent'> | Prisma.TransactionClient;

/** Durable history of sensitive actions. Never put tokens, file contents or unnecessary personal data in context. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}
  async record(actor: string, action: string, recordType: string, recordId: string, context?: Prisma.InputJsonValue, db: Db = this.prisma) {
    await db.auditEvent.create({ data: { actor, action, recordType, recordId, context } });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
