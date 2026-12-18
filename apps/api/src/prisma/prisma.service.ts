import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * SQLite tuned for a live demo: a single connection (no SQLITE_BUSY between concurrent
 * Red/Blue work) in WAL mode with synchronous=NORMAL (no fsync on every write).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const url = process.env.DATABASE_URL ?? 'file:./dev.db';
    super({ datasources: { db: { url: url.includes('connection_limit') ? url : `${url}${url.includes('?') ? '&' : '?'}connection_limit=1` } } });
  }
  async onModuleInit() {
    await this.$connect();
    await this.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
    await this.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');
    await this.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
