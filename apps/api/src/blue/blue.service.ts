import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from '../events/events.service';
import { ClockService } from '../common/clock.service';
import { RiskService } from '../risk/risk.service';
import { LlmService } from '../llm/llm.service';
import { DemoStateService } from '../demo/demo-state.service';
import { LlmBlock, LlmMessage, textOf } from '../llm/llm.types';
import { BlueQueueService } from './blue-queue.service';
import { ToolContext, ToolRunnerService, clusterFacts } from './tool-runner.service';
import { RulesService, describeRule, sameDef } from './rules.service';
import { accountAgeHours, clusterOf, manipulationTransfers } from '../risk/engine';
import { EXPECTED_LEARNED_RULE, SUSPICIOUS } from '../risk/risk.config';
import { fmtUsd, parseJson } from '../common/json';
import { BLUE_SYSTEM_PROMPT, INCIDENT_SYSTEM_PROMPT } from './prompts';

const MAX_TURNS = 8;
const ALERT_TOOLS = [
  'get_alert_context',
  'get_cluster',
  'get_field_agent',
  'hold_transactions',
  'warn_field_agent',
  'notify_victims',
  'ask_account_holders',
  'report_manipulation_attempt',
  'freeze_cluster',
  'suspend_agent_float',
];

@Injectable()
export class BlueService implements OnModuleInit {
  private readonly logger = new Logger('BLUE');

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly clock: ClockService,
    private readonly risk: RiskService,
    private readonly llm: LlmService,
    private readonly demo: DemoStateService,
    private readonly tools: ToolRunnerService,
    private readonly rules: RulesService,
    private readonly queue: BlueQueueService,
  ) {}

  onModuleInit() {
    this.queue.register(this);
  }

  // ================================================================== alerts

  async handleAlert(alertId: string): Promise<void> {
    const epoch = this.demo.epoch;
    let explanation: string | null = null;
    if (this.llm.enabled) {
      try {
        explanation = await this.llmLoop(alertId, epoch);
      } catch (e) {
        this.logger.warn(`[BLUE] LLM analysis failed (${(e as Error).message}) → deterministic fallback`);
      }
    }
    if (epoch !== this.demo.epoch) return;
    // Deterministic baseline: always runs (idempotent). With the LLM it is a safety net,
    // without it, it IS the analysis. The blocking decision itself never depends on the LLM.
    await this.fallback(alertId, explanation);
  }

  /** §6.4 — same functional result as the LLM, no LLM involved. */
  async fallback(alertId: string, llmExplanation: string | null = null): Promise<void> {
    const alert = await this.prisma.alert.findUnique({ where: { id: alertId } });
    if (!alert) return;
    const ctx: ToolContext = { alertId, mode: llmExplanation ? 'LLM' : 'FALLBACK' };
    const run = (name: string, input: unknown) => this.tools.run(name, input, ctx);

    if (alert.kind === 'AGENT') {
      const agent = await this.prisma.fieldAgent.findUnique({ where: { code: alert.entityId } });
      if (!agent) return;
      const info = (await this.tools.getFieldAgent(agent.code)) as { recentCashouts60min?: { customerId: string; amount: number }[] };
      const recent = info.recentCashouts60min ?? [];
      const accounts = new Set(recent.map((r) => r.customerId)).size;
      const amount = recent.reduce((a, r) => a + r.amount, 0);
      if (agent.status === 'ACTIVE') {
        await run('suspend_agent_float', {
          agentCode: agent.code,
          reason: `${accounts} comptes suspects ont tenté un retrait chez ${agent.name} en moins d'une heure.`,
        });
      }
      const text =
        llmExplanation ??
        `${accounts} comptes suspects ont tenté de retirer ${fmtUsd(amount)} chez ${agent.name} (${agent.code}) en moins d'une heure. ` +
          `La suspension de son float est proposée et attend une validation humaine. Les faits ne permettent pas de conclure à une complicité de l'agent.`;
      await this.saveExplanation(alertId, text, llmExplanation ? 'LLM' : 'FALLBACK');
      return;
    }

    // ---- TRANSACTION alert
    const tx = await this.prisma.transaction.findUnique({ where: { id: alert.entityId } });
    if (!tx) return;
    const snap = await this.risk.snapshot();
    const asOf = this.clock.nowMs();

    // 1. Cluster
    const cluster = [...new Set([...parseJson<string[]>(alert.clusterIds, []), ...clusterOf(snap, tx.customerId, asOf)])].sort();
    await this.prisma.alert.update({ where: { id: alertId }, data: { clusterIds: JSON.stringify(cluster) } });
    const already = await this.prisma.event.findFirst({ where: { type: 'CLUSTER_DETECTED', payload: { contains: alertId } } });
    if (!already) {
      await this.events.emit('CLUSTER_DETECTED', 'BLUE', `Réseau détecté : ${cluster.length} comptes liés`, { alertId, customerIds: cluster, size: cluster.length }, tx.scenarioRunId);
    }
    const facts = clusterFacts(snap, cluster, asOf);

    // 2. Hold in-flight cashouts of the group
    const inflight = await this.prisma.transaction.findMany({ where: { type: 'CASHOUT', customerId: { in: cluster }, status: { in: ['PENDING', 'HELD'] } } });
    if (inflight.length) await run('hold_transactions', { txIds: inflight.map((t) => t.id), reason: 'réseau de mules détecté' });

    // 3. Field agent
    if (tx.agentCode) await run('warn_field_agent', { agentCode: tx.agentCode, txId: tx.id });

    // 4. Victims and holders of old accounts
    const victimIds = facts.upstreamVictims.map((v) => v.customerId);
    if (victimIds.length) await run('notify_victims', { customerIds: victimIds });
    const old = cluster.filter((id) => accountAgeHours(snap, id, asOf) >= SUSPICIOUS.maxAgeHours);
    if (old.length) await run('ask_account_holders', { customerIds: old });

    // 5. Manipulation attempt in a memo
    const manip = cluster.flatMap((id) => manipulationTransfers(snap, id, asOf));
    if (manip.length && !alert.manipulationAttempt) {
      await run('report_manipulation_attempt', { txId: manip[0].id, excerpt: (manip[0].memo ?? '').slice(0, 200) });
    }

    // 6. Freeze proposal (human approval)
    await run('freeze_cluster', { customerIds: cluster, reason: `Réseau de ${cluster.length} comptes liés recevant l'argent de victimes et le retirant en cash.` });

    // Extra: suspend agent if ≥ 3 accounts of the group tried a cashout at the same agent
    const perAgent = new Map<string, Set<string>>();
    for (const c of facts.cashouts) if (c.agentCode) (perAgent.get(c.agentCode) ?? perAgent.set(c.agentCode, new Set()).get(c.agentCode)!).add(c.customerId);
    for (const [code, set] of perAgent) {
      const ag = await this.prisma.fieldAgent.findUnique({ where: { code } });
      if (set.size >= 3 && ag?.status === 'ACTIVE') {
        await run('suspend_agent_float', { agentCode: code, reason: `${set.size} comptes du groupe ont tenté un retrait chez cet agent.` });
      }
    }

    // 7. Explanation
    if (llmExplanation) {
      await this.saveExplanation(alertId, llmExplanation, 'LLM');
      return;
    }
    const recent = cluster.filter((id) => accountAgeHours(snap, id, asOf) < SUSPICIOUS.maxAgeHours).length;
    const agents = [...new Set(facts.cashouts.map((c) => c.agentCode).filter(Boolean) as string[])];
    const agentNames = agents.map((c) => `${snap.agents.get(c)?.name ?? c} (${c})`).join(', ') || tx.agentCode;
    const fresh = await this.prisma.alert.findUnique({ where: { id: alertId } });
    const text =
      `Réseau de ${plural(cluster.length, 'compte lié', 'comptes liés')} par ${plural(facts.links.length, 'transfert', 'transferts')} ` +
      `(${recent} ${recent > 1 ? 'créés' : 'créé'} récemment, ${plural(cluster.length - recent, 'compte ancien', 'comptes anciens')} au comportement anormal). ` +
      `${fmtUsd(facts.totalFromVictims)} ${facts.totalFromVictims > 1 ? 'reçus' : 'reçu'} de ${plural(facts.upstreamVictims.length, 'victime', 'victimes')}, retirés chez ${agentNames}.` +
      (fresh?.manipulationAttempt ? " Tentative de manipulation de l'IA détectée dans un motif de transfert." : '');
    await this.saveExplanation(alertId, text, 'FALLBACK');
  }

  private async saveExplanation(alertId: string, text: string, source: 'LLM' | 'FALLBACK') {
    const alert = await this.prisma.alert.findUnique({ where: { id: alertId } });
    if (!alert || alert.explanation) return;
    await this.prisma.alert.update({ where: { id: alertId }, data: { explanation: text } });
    await this.events.emit('BLUE_DECISION', 'BLUE', text, { alertId, source, kind: alert.kind });
  }

  /** §6.3 — tool-calling loop. Returns the final explanation, throws on any anomaly (→ fallback). */
  private async llmLoop(alertId: string, epoch: number): Promise<string> {
    const alert = await this.prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    const messages: LlmMessage[] = [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              alert.kind === 'AGENT'
                ? `Nouvelle alerte ${alertId} de type AGENT sur l'agent de terrain ${alert.entityId} (score ${alert.score}). Analyse-la et agis.`
                : `Nouvelle alerte ${alertId} de type TRANSACTION (retrait ${alert.entityId}, score ${alert.score}/100). Analyse-la et agis.`,
          },
        ],
      },
    ];
    const ctx: ToolContext = { alertId, mode: 'LLM' };
    return this.loop(BLUE_SYSTEM_PROMPT, messages, ALERT_TOOLS, ctx, epoch);
  }

  private async loop(system: string, messages: LlmMessage[], toolNames: string[], ctx: ToolContext, epoch: number): Promise<string> {
    const tools = this.tools.llmTools(toolNames);
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      if (epoch !== this.demo.epoch || !this.llm.enabled) throw new Error('aborted');
      const r = await this.llm.complete({ system, messages, tools, maxTokens: 4000 });
      messages.push({ role: 'assistant', content: r.content, raw: r.raw });
      if (r.stopReason === 'end_turn') {
        const text = textOf(r);
        if (!text) throw new Error('empty final answer');
        return text.slice(0, 900);
      }
      if (r.stopReason !== 'tool_use') throw new Error(`unexpected stop reason ${r.stopReason}`);
      const results: LlmBlock[] = [];
      for (const b of r.content) {
        if (b.type !== 'tool_use') continue;
        const out = await this.tools.run(b.name, b.input, ctx);
        results.push({ type: 'tool_result', toolUseId: b.id, content: JSON.stringify(out.result), isError: !out.ok });
      }
      messages.push({ role: 'user', content: results });
    }
    throw new Error('max turns reached');
  }

  // ================================================================== learning loop (§9)

  async handleIncident(runId: string): Promise<void> {
    const epoch = this.demo.epoch;
    const passed = await this.prisma.transaction.findMany({ where: { scenarioRunId: runId, type: 'CASHOUT', status: 'COMPLETED', isFraud: true }, orderBy: { createdAt: 'asc' } });
    if (passed.length === 0) return;
    const existing = (await this.prisma.rule.findMany({ where: { source: 'LEARNED' } })).find((r) => sameDef(parseJson(r.definition, EXPECTED_LEARNED_RULE.definition), EXPECTED_LEARNED_RULE.definition));
    if (existing) return; // already learned (active or awaiting approval)

    const snap = await this.risk.snapshot();
    const reference = await this.rules.backtest(EXPECTED_LEARNED_RULE.definition, EXPECTED_LEARNED_RULE.weight);
    const total = passed.reduce((a, t) => a + t.amount, 0);
    const rows = passed.map((t) => {
      const ag = snap.agents.get(t.agentCode ?? '');
      return `- ${t.createdAt.toISOString().slice(11, 19)} : compte ${t.customerId} (âge ${Math.round(accountAgeHours(snap, t.customerId, +t.createdAt))} h), ${fmtUsd(t.amount)} chez ${t.agentCode} (zone ${ag?.zone}), score ${t.riskScore}`;
    });

    let proposed = false;
    let explanation: string | null = null;
    if (this.llm.enabled) {
      try {
        const ctx: ToolContext = { mode: 'LLM', minFraudCaught: reference.fraudCaught };
        explanation = await this.loop(
          INCIDENT_SYSTEM_PROMPT,
          [{ role: 'user', content: [{ type: 'text', text: `Incident ${runId} : ${fmtUsd(total)} de fraude sont passés malgré le bouclier.\nRetraits frauduleux passés :\n${rows.join('\n')}\nPropose une règle.` }] }],
          ['propose_rule'],
          ctx,
          epoch,
        );
        proposed = (await this.prisma.rule.count({ where: { source: 'LEARNED' } })) > 0;
      } catch (e) {
        this.logger.warn(`[BLUE] LLM incident analysis failed (${(e as Error).message}) → fallback rule`);
      }
    }
    if (epoch !== this.demo.epoch) return;
    if (!proposed) {
      const r = await this.tools.run(
        'propose_rule',
        {
          ...EXPECTED_LEARNED_RULE,
          rationale: `${passed.length} comptes récents, sans lien de transfert entre eux, ont retiré ${fmtUsd(total)} dans la même zone en moins de 2 h : c'est une coordination.`,
        },
        { mode: 'FALLBACK' },
      );
      proposed = r.ok;
      explanation = null;
    }
    const text =
      explanation ??
      `${fmtUsd(total)} sont passés : ${passed.length} comptes récents sans transfert entre eux ont retiré l'argent dans la même zone en moins de 2 h. ` +
        `Règle proposée : ${describeRule(EXPECTED_LEARNED_RULE.definition)}, testée sur l'historique (${reference.fraudCaught}/${reference.fraudTotal} fraudes repérées, ${(reference.falsePositiveRate * 100).toFixed(0)} % de faux positifs).`;
    await this.events.emit('BLUE_DECISION', 'BLUE', text, { runId, source: explanation ? 'LLM' : 'FALLBACK', kind: 'INCIDENT', proposed }, runId);
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
