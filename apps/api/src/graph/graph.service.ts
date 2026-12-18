import { Injectable } from '@nestjs/common';
import type { GraphDto, GraphEdge, GraphNode } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ClockService } from '../common/clock.service';
import { RiskService } from '../risk/risk.service';
import { accountAgeHours, clusterOf, latestRebind, suspiciousAccounts } from '../risk/engine';
import { MANIPULATION_REGEX, SUSPICIOUS, WINDOW } from '../risk/risk.config';
import { parseJson } from '../common/json';

@Injectable()
export class GraphService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly risk: RiskService,
  ) {}

  /** Node kinds are derived from metrics, never from the ground-truth `role`. */
  async graph(): Promise<GraphDto> {
    const snap = await this.risk.snapshot();
    const asOf = this.clock.nowMs();
    const week = (t: { createdAt: number }) => t.createdAt <= asOf && t.createdAt > asOf - WINDOW.week;
    const susp = new Set(suspiciousAccounts(snap, asOf));

    const openAlerts = await this.prisma.alert.findMany({ where: { status: 'OPEN' } });
    const flaggedIds = new Set<string>();
    for (const a of openAlerts) {
      if (a.kind === 'AGENT') flaggedIds.add(`agent:${a.entityId}`);
      else for (const id of parseJson<string[]>(a.clusterIds, [])) for (const m of clusterOf(snap, id, asOf).concat(id)) flaggedIds.add(m);
    }

    const nodes = new Map<string, GraphNode>();
    const edges: GraphEdge[] = [];
    for (const id of susp) {
      const c = snap.customers.get(id)!;
      const frozen = c.status === 'FROZEN';
      nodes.set(id, {
        id,
        kind: accountAgeHours(snap, id, asOf) < SUSPICIOUS.maxAgeHours ? 'MULE' : 'LENT',
        label: c.name,
        flagged: frozen || flaggedIds.has(id),
        frozen,
      });
      const rb = latestRebind(snap, id, asOf);
      if (rb && week({ createdAt: rb.linkedAt })) {
        const devId = `device:${rb.deviceId}`;
        nodes.set(devId, { id: devId, kind: 'DEVICE', label: rb.deviceId, flagged: flaggedIds.has(id) });
        edges.push({ id: `rebind:${id}`, kind: 'REBIND', source: devId, target: id });
      }
    }
    for (const t of snap.transfers) {
      if (!week(t) || !t.toCustomerId || !susp.has(t.toCustomerId)) continue;
      if (!susp.has(t.customerId) && !nodes.has(t.customerId)) {
        const c = snap.customers.get(t.customerId)!;
        nodes.set(t.customerId, { id: t.customerId, kind: 'VICTIM', label: c.name, flagged: false });
      }
      edges.push({
        id: t.id,
        kind: 'TRANSFER',
        source: t.customerId,
        target: t.toCustomerId,
        amount: t.amount,
        status: t.status as GraphEdge['status'],
        manipulation: !!t.memo && MANIPULATION_REGEX.test(t.memo),
      });
    }
    for (const c of snap.cashouts) {
      if (!week(c) || !susp.has(c.customerId) || !c.agentCode) continue;
      const aid = `agent:${c.agentCode}`;
      if (!nodes.has(aid)) {
        const a = snap.agents.get(c.agentCode)!;
        nodes.set(aid, {
          id: aid,
          kind: 'AGENT',
          label: `${a.name} (${a.code})`,
          flagged: a.status === 'SUSPENDED' || flaggedIds.has(aid),
          suspended: a.status === 'SUSPENDED',
        });
      }
      edges.push({ id: c.id, kind: 'CASHOUT', source: c.customerId, target: aid, amount: c.amount, status: c.status as GraphEdge['status'] });
    }
    return { nodes: [...nodes.values()], edges };
  }
}
