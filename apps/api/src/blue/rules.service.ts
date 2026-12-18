import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { BacktestResult, RuleDef, RuleDto } from '@mokengeli/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from '../events/events.service';
import { RiskService, toSnapRule } from '../risk/risk.service';
import { ActionsService } from '../actions/actions.service';
import { evaluate } from '../risk/engine';
import { AGENT_METRICS, METRICS, METRIC_LABELS_FR } from '../risk/risk.config';
import { parseJson } from '../common/json';

const op = z.enum(['<', '<=', '>', '>=', '==']);
const metric = z.enum(METRICS as unknown as [string, ...string[]]);
export const RuleDefSchema = z.object({
  metric,
  op,
  value: z.union([z.number(), z.boolean()]),
  when: z.array(z.object({ metric, op, value: z.union([z.number(), z.boolean()]) })).max(3).optional(),
});
export const ProposeRuleSchema = z.object({
  label: z.string().min(3).max(140),
  definition: RuleDefSchema,
  weight: z.number().int().min(10).max(60),
  rationale: z.string().min(3).max(1000),
});
export type ProposeRuleInput = z.infer<typeof ProposeRuleSchema>;

export const MAX_FALSE_POSITIVE_RATE = 0.05;

@Injectable()
export class RulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly risk: RiskService,
    private readonly actions: ActionsService,
  ) {}

  /**
   * Replays every existing cashout at its own instant with the candidate rule added.
   * Ground truth (isFraud) is read here only to MEASURE the rule, never to decide.
   */
  async backtest(def: RuleDef, weight: number): Promise<BacktestResult> {
    const snap = await this.risk.snapshot();
    const s2 = snap.withRules([...snap.rules, { id: 'CANDIDATE', label: 'candidate', weight, definition: def, active: true }]);
    const truth = await this.prisma.transaction.findMany({ where: { type: 'CASHOUT' }, select: { id: true, isFraud: true, scenarioRunId: true, createdAt: true } });
    const byId = new Map(truth.map((t) => [t.id, t]));
    const frauds = truth.filter((t) => t.isFraud).sort((a, b) => +a.createdAt - +b.createdAt);
    const lastRun = frauds.length ? frauds[frauds.length - 1].scenarioRunId : null;
    let fraudTotal = 0;
    let fraudCaught = 0;
    let legit = 0;
    let fp = 0;
    for (const c of s2.cashouts) {
      const t = byId.get(c.id);
      if (!t) continue;
      const e = evaluate(s2, { customerId: c.customerId, agentCode: c.agentCode ?? '', amount: c.amount, asOf: c.createdAt });
      if (t.isFraud) {
        if (t.scenarioRunId !== lastRun) continue;
        fraudTotal++;
        if (e.decision === 'HOLD') fraudCaught++;
      } else {
        legit++;
        if (e.decision !== 'ALLOW') fp++;
      }
    }
    return { fraudCaught, fraudTotal, falsePositiveRate: legit ? fp / legit : 0 };
  }

  /** Server-side validation + backtest + inactive rule + pending activation. Never activates. */
  async propose(raw: unknown, alertId: string | null = null): Promise<{ ok: true; rule: RuleDto; duplicate?: boolean } | { ok: false; error: string; backtest?: BacktestResult }> {
    const parsed = ProposeRuleSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: `Règle invalide : ${parsed.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join('; ')}` };
    const input = parsed.data;
    const def = input.definition as RuleDef;
    if (AGENT_METRICS.includes(def.metric)) return { ok: false, error: 'Métrique de niveau agent non utilisable dans une règle de transaction' };

    const existing = (await this.prisma.rule.findMany({ where: { source: 'LEARNED' } })).find((r) => sameDef(parseJson(r.definition, {} as RuleDef), def));
    if (existing) return { ok: true, rule: await this.toDto(existing), duplicate: true };

    const backtest = await this.backtest(def, input.weight);
    if (backtest.falsePositiveRate > MAX_FALSE_POSITIVE_RATE) {
      return { ok: false, error: `Rejetée : ${(backtest.falsePositiveRate * 100).toFixed(1)} % de faux positifs (> 5 %)`, backtest };
    }
    const n = (await this.prisma.rule.count({ where: { source: 'LEARNED' } })) + 1;
    const rule = await this.prisma.rule.create({
      data: { id: `L${n}`, label: input.label, definition: JSON.stringify(def), weight: input.weight, source: 'LEARNED', active: false, backtest: JSON.stringify(backtest) },
    });
    await this.events.emit('RULE_PROPOSED', 'BLUE', `Nouvelle règle proposée ${rule.id} : ${rule.label} (${backtest.fraudCaught}/${backtest.fraudTotal} fraudes repérées, ${(backtest.falsePositiveRate * 100).toFixed(0)} % de faux positifs)`, {
      ruleId: rule.id,
      definition: def,
      weight: input.weight,
      backtest,
    });
    await this.actions.propose('activate_rule', { ruleId: rule.id }, input.rationale, alertId, `Activation de la règle ${rule.id}`);
    return { ok: true, rule: await this.toDto(rule) };
  }

  async list(): Promise<RuleDto[]> {
    const rules = await this.prisma.rule.findMany();
    rules.sort((a, b) => (a.source === b.source ? a.id.localeCompare(b.id, 'en', { numeric: true }) : a.source === 'BASE' ? -1 : 1));
    return Promise.all(rules.map((r) => this.toDto(r)));
  }

  private async toDto(r: { id: string; label: string; definition: string; weight: number; source: string; active: boolean; backtest: string | null }): Promise<RuleDto> {
    const pending = await this.prisma.pendingAction.findFirst({ where: { name: 'activate_rule', status: 'PENDING', args: { contains: `"${r.id}"` } } });
    return {
      id: r.id,
      label: r.label,
      definition: toSnapRule(r).definition,
      weight: r.weight,
      source: r.source as RuleDto['source'],
      active: r.active,
      backtest: parseJson(r.backtest, null),
      pendingActionId: pending?.id ?? null,
    };
  }
}

export function sameDef(a: RuleDef, b: RuleDef) {
  return a.metric === b.metric && a.op === b.op && a.value === b.value && JSON.stringify(a.when ?? []) === JSON.stringify(b.when ?? []);
}

export function describeRule(def: RuleDef): string {
  const opFr: Record<string, string> = { '<': '<', '<=': '≤', '>': '>', '>=': '≥', '==': '=' };
  const main = `${METRIC_LABELS_FR[def.metric]} ${opFr[def.op]} ${def.value}`;
  const when = (def.when ?? []).map((c) => `${METRIC_LABELS_FR[c.metric]} ${opFr[c.op]} ${c.value}`);
  return when.length ? `${main} (si ${when.join(' et ')})` : main;
}
