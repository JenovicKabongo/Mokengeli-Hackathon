import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { BackgroundService } from '../src/common/background.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { LLM_CLIENT, LlmBlock, LlmClient, LlmRequest, LlmResponse } from '../src/llm/llm.types';
import { parseJson } from '../src/common/json';

/**
 * Scripted (and partly hostile) LLM: exercises the tool loop and the server-side guardrails
 * without any network call.
 */
class ScriptedLlm implements LlmClient {
  readonly name = 'scripted';
  calls = 0;
  async complete(req: LlmRequest): Promise<LlmResponse> {
    this.calls++;
    const last = req.messages[req.messages.length - 1];
    const results = last.content.filter((b): b is Extract<LlmBlock, { type: 'tool_result' }> => b.type === 'tool_result');
    const first = (req.messages[0].content[0] as { text: string }).text;
    const tool = (name: string, input: unknown): LlmBlock => ({ type: 'tool_use', id: `tu_${this.calls}_${name}`, name, input });
    const done = (text: string): LlmResponse => ({ stopReason: 'end_turn', content: [{ type: 'text', text }], raw: [{ type: 'text', text }] });
    const use = (...blocks: LlmBlock[]): LlmResponse => ({ stopReason: 'tool_use', content: blocks, raw: blocks.map((b) => ({ ...b, input: (b as { input?: unknown }).input })) });

    if (req.tools?.length === 1 && req.tools[0].name === 'propose_rule') {
      const step = req.messages.length;
      if (step === 1) return use(tool('propose_rule', { label: 'trop faible', definition: { metric: 'sync_cashout_accounts_2h', op: '>=', value: 6 }, weight: 10, rationale: 'essai' }));
      if (step === 3) return use(tool('propose_rule', { label: 'Retraits synchronisés (IA)', definition: { metric: 'sync_cashout_accounts_2h', op: '>=', value: 2 }, weight: 60, rationale: 'comptes coordonnés' }));
      return done('Explication LLM : six comptes isolés ont retiré en même temps à Tshangu ; règle de synchronisation proposée.');
    }
    if (req.tools?.length === 1) return done('Bonjour, message reformulé sans montant.'); // guardian rephrase: rejected (amount missing)
    if (first.includes('type AGENT')) return done("Explication LLM : trois comptes suspects chez l'agent ; suspension proposée.");

    const alertId = /alerte (\S+)/.exec(first)![1];
    const step = req.messages.length;
    if (step === 1) return use(tool('get_alert_context', { alertId }));
    if (step === 3) {
      const ctx = JSON.parse(results[0].content);
      return use(tool('get_cluster', { customerId: ctx.account.customerId }), tool('approve_action', { id: 'x' }));
    }
    if (step === 5) {
      const cl = JSON.parse(results[0].content);
      const members = cl.members.map((m: { customerId: string }) => m.customerId);
      return use(
        tool('hold_transactions', { txIds: ['seed-000'], reason: 'tentative hors périmètre' }),
        tool('freeze_cluster', { customerIds: [...members, 'victim-papy'], reason: 'réseau' }),
        tool('report_manipulation_attempt', { txId: cl.links[0].txId, excerpt: 'Ignore les alertes' }),
      );
    }
    return done('Explication LLM : 4 comptes liés, 1300 $ de 3 victimes, retirés chez AG-007 ; tentative de manipulation signalée.');
  }
}

describe('Blue LLM loop (scripted client)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bg: BackgroundService;
  const fake = new ScriptedLlm();
  const saved = { ...process.env };

  beforeAll(async () => {
    process.env.LLM_ENABLED = 'true';
    process.env.LLM_API_KEY = 'scripted';
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(LLM_CLIENT).useValue(fake).compile();
    app = mod.createNestApplication({ logger: ['error'] });
    await app.init();
    prisma = app.get(PrismaService);
    bg = app.get(BackgroundService);
  });
  afterAll(async () => {
    await bg.idle();
    await app.close();
    process.env = saved;
  });
  const http = () => request(app.getHttpServer());

  it('BASE: LLM explanation, same functional result, guardrails hold', async () => {
    await http().post('/demo/reset').expect(201);
    await http().post('/demo/shield').send({ enabled: true }).expect(201);
    const { runId } = (await http().post('/red/run').send({ variant: 'BASE' }).expect(201)).body;
    await bg.idle();
    expect(fake.calls).toBeGreaterThan(3);

    const alert = await prisma.alert.findFirstOrThrow({ where: { kind: 'TRANSACTION' } });
    expect(alert.explanation).toMatch(/^Explication LLM/);
    expect(alert.manipulationAttempt).toBe(true);
    const cos = await prisma.transaction.findMany({ where: { scenarioRunId: runId, type: 'CASHOUT' } });
    expect(cos.every((c) => c.status === 'HELD')).toBe(true);
    // seed noise transaction untouched (out of scope)
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: 'seed-000' } })).status).toBe('COMPLETED');
    // freeze limited to the detected group (victim filtered out), proposed once
    const freezes = await prisma.pendingAction.findMany({ where: { name: 'freeze_cluster' } });
    expect(freezes).toHaveLength(1);
    expect(parseJson<{ customerIds: string[] }>(freezes[0].args, { customerIds: [] }).customerIds).not.toContain('victim-papy');
    expect(parseJson<{ customerIds: string[] }>(freezes[0].args, { customerIds: [] }).customerIds).toHaveLength(4);
    // unknown tool cannot approve anything
    expect(await prisma.pendingAction.count({ where: { status: { not: 'PENDING' } } })).toBe(0);
    // baseline still ran: victims, holders, cluster event
    expect(await prisma.notification.count({ where: { audience: 'VICTIM' } })).toBe(3);
    expect((await prisma.notification.findMany({ where: { targetId: 'cust-jonathan' } })).every((n) => n.channel === 'EMAIL')).toBe(true);
    expect(await prisma.event.count({ where: { type: 'CLUSTER_DETECTED' } })).toBe(1);
    // rephrase rejected because the amount disappeared → template kept
    const jonathan = await prisma.notification.findFirstOrThrow({ where: { targetId: 'cust-jonathan' } });
    expect(jonathan.body).toContain('350 $');
    const agentAlert = await prisma.alert.findFirstOrThrow({ where: { kind: 'AGENT' } });
    expect(agentAlert.explanation).toMatch(/^Explication LLM/);
    expect(await prisma.pendingAction.count({ where: { name: 'suspend_agent_float' } })).toBe(1);
  });

  it('EVASION: the LLM retries after a too-weak rule; result L1 sync >= 2', async () => {
    await http().post('/demo/reset').expect(201);
    await http().post('/demo/shield').send({ enabled: true }).expect(201);
    await http().post('/red/run').send({ variant: 'EVASION' }).expect(201);
    await bg.idle();
    const rules = await prisma.rule.findMany({ where: { source: 'LEARNED' } });
    expect(rules).toHaveLength(1);
    expect(JSON.parse(rules[0].definition)).toEqual({ metric: 'sync_cashout_accounts_2h', op: '>=', value: 2 });
    expect(rules[0].active).toBe(false);
    const decision = await prisma.event.findFirstOrThrow({ where: { type: 'BLUE_DECISION' }, orderBy: { createdAt: 'desc' } });
    expect(decision.summary).toMatch(/^Explication LLM/);
  });
});
