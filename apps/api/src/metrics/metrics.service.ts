import { Injectable } from '@nestjs/common';
import type { MetricsDto } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { parseJson } from '../common/json';

@Injectable()
export class MetricsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Aggregates only: isFraud never leaves the server row by row. */
  async get(): Promise<MetricsDto> {
    const cashouts = await this.prisma.transaction.findMany({ where: { type: 'CASHOUT' }, select: { status: true, amount: true, isFraud: true } });
    const sum = (f: (t: (typeof cashouts)[number]) => boolean) => cashouts.filter(f).reduce((a, t) => a + t.amount, 0);
    const [alertsRaised, requested, ended, frozenAccounts, suspendedAgents, manipulationAttempts] = await Promise.all([
      this.prisma.event.findMany({ where: { type: 'ALERT_RAISED' } }),
      this.prisma.event.findMany({ where: { type: 'CASHOUT_REQUESTED' } }),
      this.prisma.event.findMany({ where: { type: 'SCENARIO_ENDED' } }),
      this.prisma.customer.count({ where: { status: 'FROZEN' } }),
      this.prisma.fieldAgent.count({ where: { status: 'SUSPENDED' } }),
      this.prisma.alert.count({ where: { manipulationAttempt: true } }),
    ]);
    const reqAt = new Map<string, number>();
    for (const e of requested) {
      const p = parseJson<{ txId?: string }>(e.payload, {});
      if (p.txId) reqAt.set(p.txId, +e.createdAt);
    }
    const delays: number[] = [];
    for (const e of alertsRaised) {
      const p = parseJson<{ txId?: string }>(e.payload, {});
      if (p.txId && reqAt.has(p.txId)) delays.push(+e.createdAt - reqAt.get(p.txId)!);
    }
    const runs = ended.map((e) => parseJson<{ passed?: number }>(e.payload, {}));
    return {
      savedAmount: sum((t) => t.isFraud && t.status === 'BLOCKED'),
      lostAmount: sum((t) => t.isFraud && t.status === 'COMPLETED'),
      avgDetectionMs: delays.length ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length) : null,
      frozenAccounts,
      suspendedAgents,
      blockedAttacks: { blocked: runs.filter((r) => (r.passed ?? 0) === 0).length, total: runs.length },
      manipulationAttempts,
      falsePositives: cashouts.filter((t) => !t.isFraud && (t.status === 'HELD' || t.status === 'BLOCKED')).length,
    };
  }
}
