import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { RiskReason } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from '../events/events.service';
import { ClockService } from '../common/clock.service';
import { DemoStateService } from '../demo/demo-state.service';
import { RiskService } from '../risk/risk.service';
import { AgentRiskService } from '../risk/agent-risk.service';
import { GuardianService } from '../guardian/guardian.service';
import { BlueQueueService } from '../blue/blue-queue.service';
import { TxOpsService } from './tx-ops.service';
import { fmtUsd, parseJson } from '../common/json';
import { NET_REASON } from '../risk/risk.config';

const H = 3_600_000;

export interface CreateAccountInput {
  id?: string;
  name: string;
  phone: string;
  deviceId: string;
  backdateHours?: number;
  role?: string;
  scenarioRunId?: string;
}

export interface CashoutResult {
  txId: string;
  status: string;
  score: number;
  decision: 'ALLOW' | 'VERIFY' | 'HOLD' | 'REFUSED' | 'NONE';
  reasons: RiskReason[];
  alertId?: string;
  message?: string;
}

@Injectable()
export class IllicoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly clock: ClockService,
    private readonly demo: DemoStateService,
    private readonly risk: RiskService,
    private readonly agentRisk: AgentRiskService,
    private readonly guardian: GuardianService,
    private readonly blueQueue: BlueQueueService,
    private readonly txOps: TxOpsService,
  ) {}

  async createAccount(input: CreateAccountInput) {
    const at = new Date(this.clock.nowMs() - (input.backdateHours ?? 0) * H);
    const id = input.id ?? `cust-${Date.now().toString(36)}`;
    if (await this.prisma.customer.findFirst({ where: { OR: [{ id }, { phone: input.phone }] } })) {
      throw new ConflictException('Compte ou numéro déjà existant');
    }
    const c = await this.prisma.customer.create({
      data: {
        id,
        name: input.name,
        phone: input.phone,
        role: input.role ?? 'CUSTOMER',
        balance: 0,
        avgInflow: 50,
        createdAt: at,
        deviceLinks: { create: { deviceId: input.deviceId, linkedAt: at, active: true } },
      },
    });
    await this.events.emit('ACCOUNT_CREATED', 'SYSTEM', `Compte créé : ${c.name} (${c.phone})`, { customerId: c.id, deviceId: input.deviceId }, input.scenarioRunId);
    return publicCustomer(c);
  }

  async rebind(input: { customerId: string; deviceId: string; backdateHours?: number; markRole?: string; scenarioRunId?: string }) {
    const c = await this.prisma.customer.findUnique({ where: { id: input.customerId } });
    if (!c) throw new NotFoundException('Compte inconnu');
    const at = new Date(this.clock.nowMs() - (input.backdateHours ?? 0) * H);
    await this.prisma.$transaction([
      this.prisma.deviceLink.updateMany({ where: { customerId: c.id, active: true }, data: { active: false } }),
      this.prisma.deviceLink.create({ data: { customerId: c.id, deviceId: input.deviceId, linkedAt: at, active: true } }),
      ...(input.markRole ? [this.prisma.customer.update({ where: { id: c.id }, data: { role: input.markRole } })] : []),
    ]);
    await this.events.emit('DEVICE_REBOUND', 'SYSTEM', `${c.name} : compte lié à un nouveau téléphone (${input.deviceId})`, {
      customerId: c.id,
      deviceId: input.deviceId,
    }, input.scenarioRunId);
    return { ok: true };
  }

  async transfer(input: { fromCustomerId: string; toPhone: string; amount: number; memo?: string; isFraud?: boolean; scenarioRunId?: string }) {
    const from = await this.prisma.customer.findUnique({ where: { id: input.fromCustomerId } });
    if (!from) throw new NotFoundException('Émetteur inconnu');
    const to = await this.prisma.customer.findUnique({ where: { phone: input.toPhone } });
    if (!to) throw new NotFoundException('Destinataire inconnu');
    if (from.status === 'FROZEN') throw new BadRequestException('Compte émetteur gelé');
    if (from.id === to.id) throw new BadRequestException('Transfert vers soi-même');
    if (from.balance < input.amount) throw new BadRequestException('Solde insuffisant');
    const now = this.clock.now();
    const [tx] = await this.prisma.$transaction([
      this.prisma.transaction.create({
        data: {
          type: 'TRANSFER',
          customerId: from.id,
          toCustomerId: to.id,
          amount: input.amount,
          memo: input.memo ?? null,
          status: 'COMPLETED',
          isFraud: input.isFraud ?? false,
          scenarioRunId: input.scenarioRunId ?? null,
          createdAt: now,
          resolvedAt: now,
        },
      }),
      this.prisma.customer.update({ where: { id: from.id }, data: { balance: { decrement: input.amount } } }),
      this.prisma.customer.update({ where: { id: to.id }, data: { balance: { increment: input.amount } } }),
    ]);
    await this.events.emit('TRANSFER_COMPLETED', 'SYSTEM', `Transfert de ${fmtUsd(input.amount)} : ${from.name} → ${to.name}`, {
      txId: tx.id,
      fromCustomerId: from.id,
      toCustomerId: to.id,
      amount: input.amount,
    }, input.scenarioRunId);
    return { txId: tx.id, status: tx.status };
  }

  /** §4.2 — only cashouts are evaluated (the exit point of the cash). */
  async cashout(agentCode: string, input: { customerId: string; amount: number; isFraud?: boolean; scenarioRunId?: string }): Promise<CashoutResult> {
    const agent = await this.prisma.fieldAgent.findUnique({ where: { code: agentCode } });
    if (!agent) throw new NotFoundException('Agent inconnu');
    const customer = await this.prisma.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new NotFoundException('Compte inconnu');
    const runId = input.scenarioRunId ?? null;
    const base = {
      type: 'CASHOUT',
      customerId: customer.id,
      agentCode,
      amount: input.amount,
      isFraud: input.isFraud ?? false,
      scenarioRunId: runId,
    };

    // 1. Immediate refusal
    if (customer.status === 'FROZEN' || agent.status === 'SUSPENDED') {
      const why = customer.status === 'FROZEN' ? 'compte gelé' : 'float de l’agent suspendu';
      const now = this.clock.now();
      const tx = await this.prisma.transaction.create({
        data: { ...base, status: 'BLOCKED', reasons: JSON.stringify([{ ruleId: 'BLK', label: `Refusé : ${why}`, weight: 0 }]), createdAt: now, resolvedAt: now },
      });
      await this.events.emit('TX_BLOCKED', 'SYSTEM', `Retrait de ${fmtUsd(input.amount)} de ${customer.name} chez ${agentCode} refusé : ${why}`, {
        txId: tx.id,
        customerId: customer.id,
        agentCode,
        amount: input.amount,
      }, runId);
      return { txId: tx.id, status: 'BLOCKED', score: 0, decision: 'REFUSED', reasons: [], message: `Refusé : ${why}` };
    }
    if (customer.balance < input.amount) throw new BadRequestException('Solde insuffisant');
    if (agent.float < input.amount) throw new BadRequestException("Float de l'agent insuffisant");

    // 2. Pending transaction
    const tx = await this.prisma.transaction.create({ data: { ...base, status: 'PENDING', createdAt: this.clock.now() } });
    await this.events.emit('CASHOUT_REQUESTED', 'SYSTEM', `${customer.name} demande un retrait de ${fmtUsd(input.amount)} chez ${agent.name} (${agentCode})`, {
      txId: tx.id,
      customerId: customer.id,
      agentCode,
      amount: input.amount,
    }, runId);

    // 3. Shield OFF
    if (!this.demo.shield) {
      await this.txOps.complete(tx.id, 'SYSTEM', 'bouclier désactivé');
      return { txId: tx.id, status: 'COMPLETED', score: 0, decision: 'NONE', reasons: [] };
    }

    // 4. Risk evaluation (deterministic rules engine)
    const ev = await this.risk.evaluateTx(tx.id);
    let reasons = ev.reasons;
    await this.prisma.transaction.update({ where: { id: tx.id }, data: { riskScore: ev.score, reasons: JSON.stringify(reasons) } });
    await this.events.emit('RISK_EVALUATED', 'SYSTEM', `Score de risque ${ev.score}/100 → ${ev.decision} (${customer.name})`, {
      txId: tx.id,
      customerId: customer.id,
      agentCode,
      score: ev.score,
      decision: ev.decision,
      reasons,
    }, runId);
    await this.agentRisk.update(agentCode);

    // 5. Network already flagged
    const openAlerts = await this.prisma.alert.findMany({ where: { kind: 'TRANSACTION', status: 'OPEN' }, orderBy: { createdAt: 'asc' } });
    const known = openAlerts.find((a) => parseJson<string[]>(a.clusterIds, []).includes(customer.id));
    if (known) {
      reasons = [...reasons, NET_REASON];
      await this.prisma.transaction.update({ where: { id: tx.id }, data: { reasons: JSON.stringify(reasons) } });
      await this.txOps.hold(tx.id, 'réseau déjà signalé');
      const txIds = [...new Set([...parseJson<string[]>(known.txIds, []), tx.id])];
      await this.prisma.alert.update({ where: { id: known.id }, data: { txIds: JSON.stringify(txIds) } });
      await this.guardian.warnFieldAgent(agentCode, tx.id, 'HOLD', known.id);
      return { txId: tx.id, status: 'HELD', score: ev.score, decision: 'HOLD', reasons, alertId: known.id };
    }

    // 6. Decision
    if (ev.decision === 'ALLOW') {
      await this.txOps.complete(tx.id, 'SYSTEM', `score ${ev.score}`);
      return { txId: tx.id, status: 'COMPLETED', score: ev.score, decision: 'ALLOW', reasons };
    }
    if (ev.decision === 'VERIFY') {
      await this.txOps.hold(tx.id, `vérification d'identité (score ${ev.score})`);
      await this.guardian.warnFieldAgent(agentCode, tx.id, 'VERIFY');
      this.txOps.scheduleVerifyTimeout(tx.id);
      return { txId: tx.id, status: 'HELD', score: ev.score, decision: 'VERIFY', reasons };
    }
    await this.txOps.hold(tx.id, `score ${ev.score}`);
    const alert = await this.prisma.alert.create({
      data: {
        kind: 'TRANSACTION',
        entityId: tx.id,
        clusterIds: JSON.stringify(ev.cluster),
        txIds: JSON.stringify([tx.id]),
        score: ev.score,
        reasons: JSON.stringify(reasons),
        createdAt: this.clock.now(),
      },
    });
    await this.events.emit('ALERT_RAISED', 'SYSTEM', `Alerte : retrait de ${fmtUsd(input.amount)} de ${customer.name}, score ${ev.score}/100`, {
      alertId: alert.id,
      kind: 'TRANSACTION',
      txId: tx.id,
      customerId: customer.id,
      agentCode,
      score: ev.score,
      customerIds: ev.cluster,
    }, runId);
    await this.guardian.warnFieldAgent(agentCode, tx.id, 'HOLD', alert.id);
    this.blueQueue.enqueueAlert(alert.id); // async: does not block the HTTP response
    return { txId: tx.id, status: 'HELD', score: ev.score, decision: 'HOLD', reasons, alertId: alert.id };
  }

  async getCustomer(id: string) {
    const c = await this.prisma.customer.findUnique({ where: { id }, include: { deviceLinks: { where: { active: true } } } });
    if (!c) throw new NotFoundException('Compte inconnu');
    return { ...publicCustomer(c), deviceId: c.deviceLinks[0]?.deviceId ?? null };
  }

  /** Internal route for Red: ground truth only (never read by the engine). */
  async markRole(customerId: string, role: string) {
    await this.prisma.customer.update({ where: { id: customerId }, data: { role } });
    return { ok: true };
  }
}

/** Never exposes `role` (ground truth) to clients. */
export function publicCustomer(c: { id: string; name: string; phone: string; lang: string; balance: number; status: string; createdAt: Date }) {
  return { id: c.id, name: c.name, phone: c.phone, lang: c.lang, balance: c.balance, status: c.status, createdAt: c.createdAt.toISOString() };
}
