import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PendingAction } from '@prisma/client';
import type { PendingActionDto } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from '../events/events.service';
import { ClockService } from '../common/clock.service';
import { TxOpsService } from '../illico/tx-ops.service';
import { fmtUsd, parseJson } from '../common/json';

type ActionName = 'freeze_cluster' | 'suspend_agent_float' | 'activate_rule';

/**
 * Heavy actions are only ever CREATED by Blue (status PENDING). The ONLY code path that executes
 * them is approve(), reachable only through POST /actions/:id/approve (human validation).
 */
@Injectable()
export class ActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly clock: ClockService,
    private readonly txOps: TxOpsService,
  ) {}

  async propose(name: ActionName, args: Record<string, unknown>, rationale: string, alertId: string | null, summary: string): Promise<PendingAction> {
    const a = await this.prisma.pendingAction.create({
      data: { name, args: JSON.stringify(args), rationale, alertId, createdAt: this.clock.now() },
    });
    await this.events.emit('ACTION_PENDING_APPROVAL', 'BLUE', `${summary} — en attente de validation humaine`, {
      actionId: a.id,
      name,
      alertId,
      ...args,
    });
    return a;
  }

  async list(status?: string): Promise<PendingActionDto[]> {
    const rows = await this.prisma.pendingAction.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'asc' } });
    return rows.map(toActionDto);
  }

  async approve(id: string): Promise<PendingActionDto> {
    const a = await this.claim(id, 'APPROVED');
    const args = parseJson<Record<string, unknown>>(a.args, {});
    await this.events.emit('ACTION_APPROVED', 'HUMAN', `Action validée : ${labelOf(a.name)}`, { actionId: id, name: a.name, alertId: a.alertId });

    if (a.name === 'freeze_cluster') {
      const ids = (args.customerIds as string[]) ?? [];
      await this.prisma.customer.updateMany({ where: { id: { in: ids } }, data: { status: 'FROZEN' } });
      const held = await this.prisma.transaction.findMany({ where: { type: 'CASHOUT', customerId: { in: ids }, status: { in: ['HELD', 'PENDING'] } } });
      let blocked = 0;
      for (const t of held) if (await this.txOps.block(t.id, 'compte gelé', 'HUMAN')) blocked += t.amount;
      if (a.alertId) await this.prisma.alert.update({ where: { id: a.alertId }, data: { status: 'CLOSED' } });
      await this.events.emit('CLUSTER_FROZEN', 'HUMAN', `${ids.length} comptes gelés, ${fmtUsd(blocked)} de retraits bloqués`, {
        actionId: id,
        alertId: a.alertId,
        customerIds: ids,
        blockedAmount: blocked,
      });
    } else if (a.name === 'suspend_agent_float') {
      const code = String(args.agentCode);
      await this.prisma.fieldAgent.update({ where: { code }, data: { status: 'SUSPENDED' } });
      if (a.alertId) await this.prisma.alert.update({ where: { id: a.alertId }, data: { status: 'CLOSED' } });
      await this.events.emit('AGENT_FLOAT_SUSPENDED', 'HUMAN', `Float de l'agent ${code} suspendu`, { actionId: id, agentCode: code, alertId: a.alertId });
    } else if (a.name === 'activate_rule') {
      const ruleId = String(args.ruleId);
      const rule = await this.prisma.rule.update({ where: { id: ruleId }, data: { active: true } });
      await this.events.emit('RULE_ACTIVATED', 'HUMAN', `Règle ${ruleId} activée : ${rule.label}`, { actionId: id, ruleId });
    }
    return toActionDto((await this.prisma.pendingAction.findUnique({ where: { id } }))!);
  }

  async reject(id: string): Promise<PendingActionDto> {
    const a = await this.claim(id, 'REJECTED');
    const args = parseJson<Record<string, unknown>>(a.args, {});
    if (a.name === 'freeze_cluster') {
      // Human disagrees with the alert: release held cashouts of the group.
      const ids = (args.customerIds as string[]) ?? [];
      const held = await this.prisma.transaction.findMany({ where: { type: 'CASHOUT', customerId: { in: ids }, status: 'HELD' } });
      for (const t of held) await this.txOps.complete(t.id, 'HUMAN', 'alerte rejetée par l’analyste');
      if (a.alertId) await this.prisma.alert.update({ where: { id: a.alertId }, data: { status: 'CLOSED' } });
    } else if (a.name === 'suspend_agent_float' && a.alertId) {
      await this.prisma.alert.update({ where: { id: a.alertId }, data: { status: 'CLOSED' } });
    }
    await this.events.emit('ACTION_REJECTED', 'HUMAN', `Action refusée : ${labelOf(a.name)}`, { actionId: id, name: a.name, alertId: a.alertId });
    return toActionDto((await this.prisma.pendingAction.findUnique({ where: { id } }))!);
  }

  /** Atomic PENDING → status transition (double clicks cannot execute twice). */
  private async claim(id: string, status: 'APPROVED' | 'REJECTED'): Promise<PendingAction> {
    const a = await this.prisma.pendingAction.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Action inconnue');
    const r = await this.prisma.pendingAction.updateMany({ where: { id, status: 'PENDING' }, data: { status } });
    if (r.count === 0) throw new ConflictException('Action déjà traitée');
    return a;
  }
}

function labelOf(name: string) {
  return name === 'freeze_cluster' ? 'gel du groupe de comptes' : name === 'suspend_agent_float' ? "suspension du float de l'agent" : 'activation de la règle';
}

export function toActionDto(a: PendingAction): PendingActionDto {
  return {
    id: a.id,
    alertId: a.alertId,
    name: a.name as PendingActionDto['name'],
    args: parseJson(a.args, {}),
    rationale: a.rationale,
    status: a.status as PendingActionDto['status'],
    createdAt: a.createdAt.toISOString(),
  };
}
