/**
 * Pure, deterministic risk engine. Works on an in-memory snapshot of the database and
 * an "asOf" instant, so the same code is used for live decisions and backtest replays.
 * It never reads the `role` / `isFraud` ground-truth fields.
 */
import type { MetricName, Op, RiskReason, RuleDef } from '@mokengeli/shared';
import { AGENT_METRICS, H, MANIPULATION_REGEX, SCORE_CAP, SUSPICIOUS, WINDOW, decide } from './risk.config';

export interface SnapCustomer {
  id: string;
  name: string;
  phone: string;
  createdAt: number;
  avgInflow: number;
  status: string;
}
export interface SnapLink {
  customerId: string;
  deviceId: string;
  linkedAt: number;
}
export interface SnapTx {
  id: string;
  type: 'TRANSFER' | 'CASHOUT';
  customerId: string;
  toCustomerId: string | null;
  agentCode: string | null;
  amount: number;
  memo: string | null;
  status: string;
  createdAt: number;
}
export interface SnapAgent {
  code: string;
  name: string;
  zone: string;
  status: string;
}
export interface SnapRule {
  id: string;
  label: string;
  weight: number;
  definition: RuleDef;
  active: boolean;
}

export class Snapshot {
  readonly customers = new Map<string, SnapCustomer>();
  readonly agents = new Map<string, SnapAgent>();
  readonly linksByCustomer = new Map<string, SnapLink[]>();
  readonly inByCustomer = new Map<string, SnapTx[]>();
  readonly outByCustomer = new Map<string, SnapTx[]>();
  readonly cashouts: SnapTx[] = [];
  readonly transfers: SnapTx[] = [];
  private readonly cache = new Map<string, unknown>();

  constructor(
    customers: SnapCustomer[],
    links: SnapLink[],
    readonly txs: SnapTx[],
    agents: SnapAgent[],
    readonly rules: SnapRule[],
  ) {
    for (const c of customers) this.customers.set(c.id, c);
    for (const a of agents) this.agents.set(a.code, a);
    for (const l of links) push(this.linksByCustomer, l.customerId, l);
    for (const t of [...txs].sort((a, b) => a.createdAt - b.createdAt)) {
      if (t.type === 'CASHOUT') {
        this.cashouts.push(t);
        push(this.outByCustomer, t.customerId, t);
      } else {
        this.transfers.push(t);
        push(this.outByCustomer, t.customerId, t);
        if (t.toCustomerId) push(this.inByCustomer, t.toCustomerId, t);
      }
    }
  }

  /** Small memo cache keyed by asOf (cluster computation is the expensive part). */
  memo<T>(key: string, fn: () => T): T {
    if (!this.cache.has(key)) this.cache.set(key, fn());
    return this.cache.get(key) as T;
  }

  /** Learned sync rule active → cluster also links synchronised cashouts. */
  get syncEdgesEnabled(): boolean {
    return this.rules.some((r) => r.active && r.definition.metric === 'sync_cashout_accounts_2h');
  }

  withRules(rules: SnapRule[]): Snapshot {
    return new Snapshot([...this.customers.values()], [...this.linksByCustomer.values()].flat(), this.txs, [...this.agents.values()], rules);
  }
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const arr = m.get(k);
  if (arr) arr.push(v);
  else m.set(k, [v]);
}

const inWindow = (t: number, asOf: number, w: number) => t <= asOf && t > asOf - w;

// ---------------------------------------------------------------- per-account metrics

export function accountAgeHours(s: Snapshot, customerId: string, asOf: number): number {
  const c = s.customers.get(customerId);
  return c ? (asOf - c.createdAt) / H : Infinity;
}

export function rebindAgeHours(s: Snapshot, customerId: string, asOf: number): number {
  const links = (s.linksByCustomer.get(customerId) ?? []).filter((l) => l.linkedAt <= asOf);
  if (links.length <= 1) return Infinity;
  const latest = Math.max(...links.map((l) => l.linkedAt));
  return (asOf - latest) / H;
}

export function latestRebind(s: Snapshot, customerId: string, asOf: number): SnapLink | null {
  const links = (s.linksByCustomer.get(customerId) ?? []).filter((l) => l.linkedAt <= asOf);
  if (links.length <= 1) return null;
  return links.reduce((a, b) => (b.linkedAt > a.linkedAt ? b : a));
}

function completedTransfers(list: SnapTx[] | undefined, asOf: number, w: number): SnapTx[] {
  return (list ?? []).filter((t) => t.type === 'TRANSFER' && t.status === 'COMPLETED' && inWindow(t.createdAt, asOf, w));
}

export function inflow24h(s: Snapshot, customerId: string, asOf: number): number {
  return completedTransfers(s.inByCustomer.get(customerId), asOf, WINDOW.day).reduce((a, t) => a + t.amount, 0);
}

export function outTransfers24h(s: Snapshot, customerId: string, asOf: number): number {
  return completedTransfers(s.outByCustomer.get(customerId), asOf, WINDOW.day).reduce((a, t) => a + t.amount, 0);
}

export function distinctSenders24h(s: Snapshot, customerId: string, asOf: number): number {
  return new Set(completedTransfers(s.inByCustomer.get(customerId), asOf, WINDOW.day).map((t) => t.customerId)).size;
}

export function inflowRatio(s: Snapshot, customerId: string, asOf: number): number {
  const c = s.customers.get(customerId);
  if (!c || c.avgInflow <= 0) return 0;
  return inflow24h(s, customerId, asOf) / c.avgInflow;
}

export function isSuspicious(s: Snapshot, customerId: string, asOf: number): boolean {
  return s.memo(`susp:${customerId}:${asOf}`, () => {
    return (
      accountAgeHours(s, customerId, asOf) < SUSPICIOUS.maxAgeHours ||
      rebindAgeHours(s, customerId, asOf) < SUSPICIOUS.maxRebindHours ||
      inflowRatio(s, customerId, asOf) >= SUSPICIOUS.minInflowRatio
    );
  });
}

export function manipulationTransfers(s: Snapshot, customerId: string, asOf: number): SnapTx[] {
  const all = [...completedTransfers(s.inByCustomer.get(customerId), asOf, WINDOW.week), ...completedTransfers(s.outByCustomer.get(customerId), asOf, WINDOW.week)];
  return all.filter((t) => !!t.memo && MANIPULATION_REGEX.test(t.memo));
}

// ---------------------------------------------------------------- clusters (union-find)

class UnionFind {
  private parent = new Map<string, string>();
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let p = this.parent.get(x)!;
    if (p !== x) {
      p = this.find(p);
      this.parent.set(x, p);
    }
    return p;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

export function suspiciousAccounts(s: Snapshot, asOf: number): string[] {
  return [...s.customers.values()].filter((c) => c.createdAt <= asOf && isSuspicious(s, c.id, asOf)).map((c) => c.id);
}

/** Returns a map customerId -> sorted member list of its cluster (suspicious accounts only). */
export function clusters(s: Snapshot, asOf: number): Map<string, string[]> {
  return s.memo(`clusters:${asOf}`, () => {
    const susp = new Set(suspiciousAccounts(s, asOf));
    const uf = new UnionFind();
    for (const id of susp) uf.find(id);
    for (const t of s.transfers) {
      if (t.status !== 'COMPLETED' || !t.toCustomerId || !inWindow(t.createdAt, asOf, WINDOW.week)) continue;
      if (susp.has(t.customerId) && susp.has(t.toCustomerId)) uf.union(t.customerId, t.toCustomerId);
    }
    if (s.syncEdgesEnabled) {
      const cs = s.cashouts.filter((c) => susp.has(c.customerId) && inWindow(c.createdAt, asOf, WINDOW.week));
      for (let i = 0; i < cs.length; i++) {
        const zi = s.agents.get(cs[i].agentCode ?? '')?.zone;
        if (!zi || zi === 'AUTRE') continue;
        for (let j = i + 1; j < cs.length; j++) {
          if (cs[j].createdAt - cs[i].createdAt > WINDOW.sync) break; // sorted by time
          const zj = s.agents.get(cs[j].agentCode ?? '')?.zone;
          if (zj === zi) uf.union(cs[i].customerId, cs[j].customerId);
        }
      }
    }
    const groups = new Map<string, string[]>();
    for (const id of susp) push(groups, uf.find(id), id);
    const out = new Map<string, string[]>();
    for (const members of groups.values()) {
      members.sort();
      for (const m of members) out.set(m, members);
    }
    return out;
  });
}

export function clusterOf(s: Snapshot, customerId: string, asOf: number): string[] {
  return clusters(s, asOf).get(customerId) ?? [customerId];
}

// ---------------------------------------------------------------- agent / zone metrics

export function agentSuspiciousAccounts60(s: Snapshot, agentCode: string, asOf: number): number {
  const ids = new Set<string>();
  for (const c of s.cashouts) {
    if (c.agentCode === agentCode && inWindow(c.createdAt, asOf, WINDOW.agentM6) && isSuspicious(s, c.customerId, asOf)) ids.add(c.customerId);
  }
  return ids.size;
}

export function syncCashoutAccounts2h(s: Snapshot, agentCode: string, asOf: number): number {
  const zone = s.agents.get(agentCode)?.zone;
  if (!zone || zone === 'AUTRE') return 0;
  const ids = new Set<string>();
  for (const c of s.cashouts) {
    if (!inWindow(c.createdAt, asOf, WINDOW.sync)) continue;
    if (s.agents.get(c.agentCode ?? '')?.zone !== zone) continue;
    if (isSuspicious(s, c.customerId, asOf)) ids.add(c.customerId);
  }
  return ids.size;
}

// ---------------------------------------------------------------- evaluation

export interface EvalContext {
  customerId: string;
  agentCode: string;
  amount: number;
  asOf: number;
}

export type Metrics = Record<MetricName, number | boolean>;

export function computeMetrics(s: Snapshot, ctx: EvalContext): Metrics {
  const { customerId: id, asOf } = ctx;
  const in24 = inflow24h(s, id, asOf);
  return {
    account_age_hours: accountAgeHours(s, id, asOf),
    passthrough_ratio_24h: in24 > 0 ? (outTransfers24h(s, id, asOf) + ctx.amount) / in24 : 0,
    distinct_senders_24h: distinctSenders24h(s, id, asOf),
    inflow_ratio_avg_24h: inflowRatio(s, id, asOf),
    rebind_age_hours: rebindAgeHours(s, id, asOf),
    cluster_size: clusterOf(s, id, asOf).length,
    manipulation_memo_7d: manipulationTransfers(s, id, asOf).length > 0,
    agent_suspicious_accounts_60min: agentSuspiciousAccounts60(s, ctx.agentCode, asOf),
    sync_cashout_accounts_2h: syncCashoutAccounts2h(s, ctx.agentCode, asOf),
  };
}

export function compare(a: number | boolean, op: Op, b: number | boolean): boolean {
  if (typeof a === 'boolean' || typeof b === 'boolean') {
    return op === '==' ? a === b : false;
  }
  switch (op) {
    case '<':
      return a < b;
    case '<=':
      return a <= b;
    case '>':
      return a > b;
    case '>=':
      return a >= b;
    default:
      return a === b;
  }
}

export function ruleSatisfied(def: RuleDef, m: Metrics): boolean {
  for (const c of def.when ?? []) if (!compare(m[c.metric], c.op, c.value)) return false;
  return compare(m[def.metric], def.op, def.value);
}

export interface Evaluation {
  score: number;
  decision: 'ALLOW' | 'VERIFY' | 'HOLD';
  reasons: RiskReason[];
  metrics: Metrics;
  cluster: string[];
}

export function evaluate(s: Snapshot, ctx: EvalContext): Evaluation {
  const metrics = computeMetrics(s, ctx);
  const reasons: RiskReason[] = [];
  let score = 0;
  for (const r of s.rules) {
    if (!r.active || AGENT_METRICS.includes(r.definition.metric)) continue;
    if (ruleSatisfied(r.definition, metrics)) {
      reasons.push({ ruleId: r.id, label: r.label, weight: r.weight });
      score += r.weight;
    }
  }
  score = Math.min(score, SCORE_CAP);
  return { score, decision: decide(score), reasons, metrics, cluster: clusterOf(s, ctx.customerId, ctx.asOf) };
}
