import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { BackgroundService } from '../src/common/background.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { DemoStateService } from '../src/demo/demo-state.service';

export interface Ctx {
  app: INestApplication;
  http: () => ReturnType<typeof request>;
  prisma: PrismaService;
  bg: BackgroundService;
  demo: DemoStateService;
}

export async function createApp(): Promise<Ctx> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication({ logger: ['error'] });
  await app.init();
  return {
    app,
    http: () => request(app.getHttpServer()),
    prisma: app.get(PrismaService),
    bg: app.get(BackgroundService),
    demo: app.get(DemoStateService),
  };
}

/** Starts a Red run and waits until it and every Blue analysis it triggered are finished. */
export async function runScenario(ctx: Ctx, variant: 'BASE' | 'EVASION'): Promise<string> {
  const res = await ctx.http().post('/red/run').send({ variant }).expect(201);
  await ctx.bg.idle();
  return res.body.runId as string;
}

export async function resetAndShield(ctx: Ctx, shield: boolean) {
  await ctx.http().post('/demo/reset').expect(201);
  await ctx.http().post('/demo/shield').send({ enabled: shield }).expect(201);
}

export const cashoutsOf = (ctx: Ctx, runId: string) =>
  ctx.prisma.transaction.findMany({ where: { scenarioRunId: runId, type: 'CASHOUT' }, orderBy: { createdAt: 'asc' } });
