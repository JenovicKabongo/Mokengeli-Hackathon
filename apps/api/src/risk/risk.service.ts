import { Injectable } from '@nestjs/common';
import type { RuleDef } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ClockService } from '../common/clock.service';
import { parseJson } from '../common/json';
import { Evaluation, SnapRule, Snapshot, evaluate } from './engine';

@Injectable()
export class RiskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
  ) {}

  /** Loads the whole (small) simulated bank in memory. Never selects role / isFraud. */
  async snapshot(): Promise<Snapshot> {
    const [customers, links, txs, agents, rules] = await Promise.all([
      this.prisma.customer.findMany({ select: { id: true, name: true, phone: true, createdAt: true, avgInflow: true, status: true } }),
      this.prisma.deviceLink.findMany({ select: { customerId: true, deviceId: true, linkedAt: true } }),
      this.prisma.transaction.findMany({
        select: { id: true, type: true, customerId: true, toCustomerId: true, agentCode: true, amount: true, memo: true, status: true, createdAt: true },
      }),
      this.prisma.fieldAgent.findMany({ select: { code: true, name: true, zone: true, status: true } }),
      this.prisma.rule.findMany(),
    ]);
    return new Snapshot(
      customers.map((c) => ({ ...c, createdAt: c.createdAt.getTime() })),
      links.map((l) => ({ ...l, linkedAt: l.linkedAt.getTime() })),
      txs.map((t) => ({ ...t, type: t.type as 'TRANSFER' | 'CASHOUT', createdAt: t.createdAt.getTime() })),
      agents,
      rules.map((r) => toSnapRule(r)),
    );
  }

  /** Live evaluation of an existing cashout transaction. */
  async evaluateTx(txId: string): Promise<Evaluation> {
    const tx = await this.prisma.transaction.findUniqueOrThrow({ where: { id: txId } });
    const snap = await this.snapshot();
    return evaluate(snap, { customerId: tx.customerId, agentCode: tx.agentCode ?? '', amount: tx.amount, asOf: this.clock.nowMs() });
  }

  nowMs() {
    return this.clock.nowMs();
  }
}

export function toSnapRule(r: { id: string; label: string; weight: number; definition: string; active: boolean }): SnapRule {
  return { id: r.id, label: r.label, weight: r.weight, active: r.active, definition: parseJson<RuleDef>(r.definition, { metric: 'account_age_hours', op: '<', value: -1 }) };
}
