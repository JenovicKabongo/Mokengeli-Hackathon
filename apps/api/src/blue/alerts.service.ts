import { Injectable } from '@nestjs/common';
import type { AlertDto } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { toActionDto } from '../actions/actions.service';
import { parseJson } from '../common/json';

@Injectable()
export class AlertsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<(AlertDto & { notes: string[] })[]> {
    const alerts = await this.prisma.alert.findMany({ orderBy: { createdAt: 'desc' }, take: 30 });
    const actions = await this.prisma.pendingAction.findMany({ where: { alertId: { in: alerts.map((a) => a.id) } }, orderBy: { createdAt: 'asc' } });
    return alerts.map((a) => ({
      id: a.id,
      kind: a.kind as AlertDto['kind'],
      entityId: a.entityId,
      clusterIds: parseJson(a.clusterIds, []),
      txIds: parseJson(a.txIds, []),
      score: a.score,
      reasons: parseJson(a.reasons, []),
      explanation: a.explanation,
      manipulationAttempt: a.manipulationAttempt,
      accountTakeover: a.accountTakeover,
      status: a.status as AlertDto['status'],
      createdAt: a.createdAt.toISOString(),
      notes: parseJson(a.notes, []),
      actions: actions.filter((x) => x.alertId === a.id).map(toActionDto),
    }));
  }
}
