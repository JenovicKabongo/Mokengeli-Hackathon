import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from '../events/events.service';
import { ClockService } from '../common/clock.service';
import { RiskService } from './risk.service';
import { BlueQueueService } from '../blue/blue-queue.service';
import { agentSuspiciousAccounts60, ruleSatisfied } from './engine';
import { AGENT_ALERT_THRESHOLD } from './risk.config';

@Injectable()
export class AgentRiskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly clock: ClockService,
    private readonly risk: RiskService,
    private readonly blueQueue: BlueQueueService,
  ) {}

  /** risk = M6 weight when the agent served too many suspicious accounts within 60 min, else 0. */
  async update(code: string): Promise<number> {
    const agent = await this.prisma.fieldAgent.findUnique({ where: { code } });
    if (!agent) return 0;
    const snap = await this.risk.snapshot();
    const asOf = this.clock.nowMs();
    const m6 = snap.rules.find((r) => r.id === 'M6');
    const count = agentSuspiciousAccounts60(snap, code, asOf);
    const m6ok = !!m6 && m6.active && ruleSatisfied(m6.definition, { agent_suspicious_accounts_60min: count } as never);
    const risk = m6ok ? m6!.weight : 0;

    if (risk !== agent.risk) {
      await this.prisma.fieldAgent.update({ where: { code }, data: { risk } });
      await this.events.emit('AGENT_RISK_UPDATED', 'SYSTEM', `Score de risque de ${agent.name} (${code}) : ${agent.risk} → ${risk}`, {
        agentCode: code,
        risk,
        previous: agent.risk,
        suspiciousAccounts60min: count,
      });
    }

    if (risk >= AGENT_ALERT_THRESHOLD && agent.status === 'ACTIVE') {
      const open = await this.prisma.alert.findFirst({ where: { kind: 'AGENT', entityId: code, status: 'OPEN' } });
      if (!open) {
        const reasons = m6ok ? [{ ruleId: 'M6', label: m6!.label, weight: m6!.weight }] : [];
        const alert = await this.prisma.alert.create({
          data: { kind: 'AGENT', entityId: code, score: risk, reasons: JSON.stringify(reasons), createdAt: this.clock.now() },
        });
        await this.events.emit('ALERT_RAISED', 'SYSTEM', `Alerte agent de terrain : ${agent.name} (${code}), score ${risk}`, {
          alertId: alert.id,
          kind: 'AGENT',
          agentCode: code,
          score: risk,
        });
        this.blueQueue.enqueueAlert(alert.id);
      }
    }
    return risk;
  }
}
