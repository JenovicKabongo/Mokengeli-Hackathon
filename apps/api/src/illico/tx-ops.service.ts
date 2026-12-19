import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from '../events/events.service';
import { ClockService } from '../common/clock.service';
import { APP_CONFIG, AppConfig } from '../config';
import { fmtUsd } from '../common/json';

/** Low-level state transitions of cashout transactions (shared by Illico, Guardian, Actions, Blue). */
@Injectable()
export class TxOpsService {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly clock: ClockService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async complete(txId: string, actor: Actor = 'SYSTEM', why = ''): Promise<boolean> {
    this.clearTimer(txId);
    const tx = await this.prisma.transaction.findUnique({ where: { id: txId } });
    if (!tx || (tx.status !== 'PENDING' && tx.status !== 'HELD')) return false;
    const updated = await this.prisma.transaction.updateMany({
      where: { id: txId, status: { in: ['PENDING', 'HELD'] } },
      data: { status: 'COMPLETED', resolvedAt: this.clock.now() },
    });
    if (updated.count === 0) return false;
    await this.prisma.customer.update({ where: { id: tx.customerId }, data: { balance: { decrement: tx.amount } } });
    if (tx.agentCode) await this.prisma.fieldAgent.update({ where: { code: tx.agentCode }, data: { float: { decrement: tx.amount } } });
    const customer = await this.prisma.customer.findUnique({ where: { id: tx.customerId }, select: { name: true } });
    await this.events.emit(
      'TX_COMPLETED',
      actor,
      `Retrait de ${fmtUsd(tx.amount)} payé à ${customer?.name ?? tx.customerId} chez ${tx.agentCode}${why ? ` (${why})` : ''}`,
      { txId, customerId: tx.customerId, agentCode: tx.agentCode, amount: tx.amount },
      tx.scenarioRunId,
    );
    return true;
  }

  async hold(txId: string, reason: string, actor: Actor = 'SYSTEM'): Promise<boolean> {
    const tx = await this.prisma.transaction.findUnique({ where: { id: txId } });
    if (!tx || tx.status !== 'PENDING') return false;
    const r = await this.prisma.transaction.updateMany({ where: { id: txId, status: 'PENDING' }, data: { status: 'HELD' } });
    if (r.count === 0) return false;
    await this.events.emit('TX_HELD', actor, `Retrait de ${fmtUsd(tx.amount)} chez ${tx.agentCode} suspendu : ${reason}`, {
      txId,
      customerId: tx.customerId,
      agentCode: tx.agentCode,
      amount: tx.amount,
      score: tx.riskScore,
    }, tx.scenarioRunId);
    return true;
  }

  async block(txId: string, reason: string, actor: Actor = 'SYSTEM'): Promise<boolean> {
    this.clearTimer(txId);
    const tx = await this.prisma.transaction.findUnique({ where: { id: txId } });
    if (!tx || (tx.status !== 'PENDING' && tx.status !== 'HELD')) return false;
    const r = await this.prisma.transaction.updateMany({
      where: { id: txId, status: { in: ['PENDING', 'HELD'] } },
      data: { status: 'BLOCKED', resolvedAt: this.clock.now() },
    });
    if (r.count === 0) return false;
    await this.events.emit('TX_BLOCKED', actor, `Retrait de ${fmtUsd(tx.amount)} chez ${tx.agentCode} bloqué : ${reason}`, {
      txId,
      customerId: tx.customerId,
      agentCode: tx.agentCode,
      amount: tx.amount,
    }, tx.scenarioRunId);
    return true;
  }

  /** VERIFY: the field agent checks the ID; after GUARDIAN_TIMEOUT_MS the cashout goes through (deliberately permissive). */
  scheduleVerifyTimeout(txId: string) {
    this.clearTimer(txId);
    const t = setTimeout(() => {
      this.timers.delete(txId);
      void this.complete(txId, 'SYSTEM', "délai de vérification d'identité écoulé").catch(() => undefined);
    }, this.config.guardianTimeoutMs);
    t.unref?.();
    this.timers.set(txId, t);
  }

  clearTimer(txId: string) {
    const t = this.timers.get(txId);
    if (t) clearTimeout(t);
    this.timers.delete(txId);
  }

  clearAllTimers() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
