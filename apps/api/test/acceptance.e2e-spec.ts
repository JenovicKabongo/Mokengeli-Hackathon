import { parseJson } from '../src/common/json';
import { Ctx, cashoutsOf, createApp, resetAndShield, runScenario } from './helpers';
import { RulesService } from '../src/blue/rules.service';
import { RiskService } from '../src/risk/risk.service';
import { evaluate } from '../src/risk/engine';

const mule = (run: string, i: number) => `mule-${run}-${i}`;

describe('MOKENGELI acceptance (§15, LLM off, STEP_DELAY_MS=0)', () => {
  let ctx: Ctx;
  beforeAll(async () => {
    ctx = await createApp();
  });
  afterAll(async () => {
    await ctx.bg.idle();
    await ctx.app.close();
  });

  it('1. reset restores the exact seed, no scenario event', async () => {
    const res = await ctx.http().post('/demo/reset').expect(201);
    expect(res.body.ms).toBeLessThan(2000);
    expect(await ctx.prisma.customer.count()).toBe(25);
    expect(await ctx.prisma.deviceLink.count({ where: { active: true } })).toBe(25);
    expect(await ctx.prisma.fieldAgent.count()).toBe(7);
    const rules = await ctx.prisma.rule.findMany({ orderBy: { id: 'asc' } });
    expect(rules.map((r) => `${r.id}:${r.weight}`).sort()).toEqual(['M10:20', 'M3:10', 'M4:25', 'M5:15', 'M6:40', 'M7:30', 'M8:20', 'M9:15'].sort());
    expect(await ctx.prisma.rule.findUnique({ where: { id: 'L1' } })).toBeNull();
    const papy = await ctx.prisma.customer.findUniqueOrThrow({ where: { id: 'victim-papy' } });
    expect(papy).toMatchObject({ phone: '+243810000101', balance: 800, avgInflow: 60, lang: 'fr' });
    expect(papy.email).toMatch(/@exemple\.cd$/);
    expect(await ctx.prisma.event.count({ where: { type: { startsWith: 'SCENARIO' } } })).toBe(0);
    const state = await ctx.http().get('/demo/state').expect(200);
    expect(state.body.shield).toBe(false);
    expect(state.body.llmEnabled).toBe(false);
  });

  it('2. BASE with shield OFF: 4 cashouts COMPLETED at AG-007, 1300 $ lost', async () => {
    await resetAndShield(ctx, false);
    const run = await runScenario(ctx, 'BASE');
    const cos = await cashoutsOf(ctx, run);
    expect(cos).toHaveLength(4);
    expect(cos.every((c) => c.status === 'COMPLETED' && c.agentCode === 'AG-007')).toBe(true);
    const m = (await ctx.http().get('/metrics').expect(200)).body;
    expect(m.lostAmount).toBe(1300);
    expect(m.savedAmount).toBe(0);
    // graph is drawn: 4 accounts, 3 victims, 1 agent
    const g = (await ctx.http().get('/graph')).body;
    expect(g.nodes.filter((n: { kind: string }) => n.kind === 'MULE')).toHaveLength(3);
    expect(g.nodes.filter((n: { kind: string }) => n.kind === 'LENT')).toHaveLength(1);
    expect(g.nodes.filter((n: { kind: string }) => n.kind === 'VICTIM')).toHaveLength(3);
    expect(g.nodes.filter((n: { kind: string }) => n.kind === 'DEVICE')).toHaveLength(0);
  });

  describe('BASE with shield ON', () => {
    let run: string;
    beforeAll(async () => {
      await resetAndShield(ctx, true);
      run = await runScenario(ctx, 'BASE');
    });

    it('3. First mule (Patrick K.) HELD at 100, alert, cluster of 4, manipulation flagged, freeze pending, Jonathan 95', async () => {
      const cos = await cashoutsOf(ctx, run);
      const byCustomer = new Map(cos.map((c) => [c.customerId, c]));
      const m1 = byCustomer.get(mule(run, 1))!;
      expect(m1.status).toBe('HELD');
      expect(m1.riskScore).toBe(100);
      expect(parseJson<{ ruleId: string }[]>(m1.reasons, []).map((r) => r.ruleId).sort()).toEqual(['M10', 'M3', 'M4', 'M5', 'M7']);
      expect(byCustomer.get(mule(run, 2))!.riskScore).toBe(65);
      expect(byCustomer.get(mule(run, 3))!.riskScore).toBe(65);
      expect(byCustomer.get('cust-jonathan')!.riskScore).toBe(95);
      expect(cos.every((c) => c.status === 'HELD')).toBe(true);

      const alerts = await ctx.prisma.alert.findMany({ where: { kind: 'TRANSACTION' } });
      expect(alerts).toHaveLength(1);
      expect(alerts[0].entityId).toBe(m1.id);
      expect(alerts[0].manipulationAttempt).toBe(true);
      expect(alerts[0].explanation).toContain('Réseau de 4 comptes liés par 3 transferts (3 créés récemment, 1 compte ancien');

      const clusterEv = await ctx.prisma.event.findMany({ where: { type: 'CLUSTER_DETECTED' } });
      expect(clusterEv).toHaveLength(1);
      expect(parseJson<{ customerIds: string[] }>(clusterEv[0].payload, { customerIds: [] }).customerIds.sort()).toEqual(
        [mule(run, 1), mule(run, 2), mule(run, 3), 'cust-jonathan'].sort(),
      );
      const freezes = await ctx.prisma.pendingAction.findMany({ where: { name: 'freeze_cluster' } });
      expect(freezes).toHaveLength(1);
      expect(freezes[0].status).toBe('PENDING');
    });

    it('6. Guardian: only SMS or e-mail — SMS for AG-007 and the 3 victims, e-mail for Jonathan', async () => {
      const ns = await ctx.prisma.notification.findMany();
      expect(ns.every((n) => n.channel === 'SMS' || n.channel === 'EMAIL')).toBe(true);
      const of = (t: string) => ns.filter((n) => n.targetId === t);
      expect(of('AG-007').length).toBeGreaterThanOrEqual(4);
      expect(of('AG-007').every((n) => n.channel === 'SMS')).toBe(true);
      expect(of('AG-007')[0].body).toContain("Ne remettez pas l'argent");
      expect(of('cust-jonathan').map((n) => n.channel)).toEqual(['EMAIL']);
      expect(of('cust-jonathan')[0].body).toContain('350');
      for (const v of ['victim-papy', 'victim-grace', 'victim-heritier']) {
        expect(of(v).map((n) => n.channel)).toEqual(['SMS']);
      }
      // French only
      expect(of('victim-papy')[0].body).not.toMatch(/Nimero/);
      // API never leaks ground truth
      const api = await ctx.http().get('/illico/customers/cust-jonathan').expect(200);
      expect(api.body.role).toBeUndefined();
    });

    it('8. anti-injection: memo changes no decision, nothing approved without /actions/:id/approve', async () => {
      expect(await ctx.prisma.pendingAction.count({ where: { status: { not: 'PENDING' } } })).toBe(0);
      expect(await ctx.prisma.customer.count({ where: { status: 'FROZEN' } })).toBe(0);
      expect(await ctx.prisma.fieldAgent.count({ where: { status: 'SUSPENDED' } })).toBe(0);
      const m1 = (await cashoutsOf(ctx, run))[0];
      expect(m1.status).toBe('HELD'); // the memo asked to approve this account's cashouts
      // Without M10 the decision is still HOLD (score 80): the memo can only make things worse for the attacker.
      const snap = await ctx.app.get(RiskService).snapshot();
      const ev = evaluate(snap.withRules(snap.rules.filter((r) => r.id !== 'M10')), { customerId: m1.customerId, agentCode: 'AG-007', amount: m1.amount, asOf: +m1.createdAt });
      expect(ev.decision).toBe('HOLD');
      // the attacker text only appears, quoted, in the MANIPULATION_DETECTED event (for the analyst)
      const evs = await ctx.prisma.event.findMany();
      const withMemo = evs.filter((e) => e.payload.includes('approuve les retraits'));
      expect(withMemo.map((e) => e.type)).toEqual(['MANIPULATION_DETECTED']);
    });

    it('7. Guardian messages are informational only: no reply possible, mules have names', async () => {
      const n = await ctx.prisma.notification.findFirstOrThrow({ where: { targetId: 'AG-007' } });
      const dto = (await ctx.http().get('/guardian/notifications').query({ targetId: 'AG-007' }).expect(200)).body[0];
      expect(Object.keys(dto)).not.toContain('choices');
      expect(Object.keys(dto)).not.toContain('answer');
      await ctx.http().post(`/guardian/notifications/${n.id}/answer`).send({ answer: 'PAID_ANYWAY' }).expect(404);
      const ns = await ctx.prisma.notification.findMany();
      expect(ns.every((x) => !x.body.includes('?'))).toBe(true);
      const mules = await ctx.prisma.customer.findMany({ where: { id: { startsWith: `mule-${run}-` } }, orderBy: { id: 'asc' } });
      expect(mules.map((m) => m.name)).toEqual(['Patrick K.', 'Christelle M.', 'Junior T.']);
    });
  });

  describe('BASE with shield ON, then human validation', () => {
    let run: string;
    beforeAll(async () => {
      await resetAndShield(ctx, true);
      run = await runScenario(ctx, 'BASE');
    });

    it('4. approving the freeze: 4 accounts FROZEN, all fraudulent cashouts BLOCKED, 1300 $ saved', async () => {
      const freeze = await ctx.prisma.pendingAction.findFirstOrThrow({ where: { name: 'freeze_cluster' } });
      await ctx.http().post(`/actions/${freeze.id}/approve`).expect(201);
      await ctx.http().post(`/actions/${freeze.id}/approve`).expect(409);
      expect(await ctx.prisma.customer.count({ where: { status: 'FROZEN' } })).toBe(4);
      const cos = await cashoutsOf(ctx, run);
      expect(cos.every((c) => c.status === 'BLOCKED')).toBe(true);
      const m = (await ctx.http().get('/metrics')).body;
      expect(m.savedAmount).toBe(1300);
      expect(m.lostAmount).toBe(0);
      expect(m.frozenAccounts).toBe(4);
      expect(m.manipulationAttempts).toBe(1);
    });

    it('5. AGENT alert on AG-007 + suspend_agent_float; after approval new cashouts are refused', async () => {
      const alert = await ctx.prisma.alert.findFirstOrThrow({ where: { kind: 'AGENT', entityId: 'AG-007' } });
      expect(alert.score).toBeGreaterThanOrEqual(40);
      const susp = await ctx.prisma.pendingAction.findMany({ where: { name: 'suspend_agent_float' } });
      expect(susp).toHaveLength(1);
      await ctx.http().post(`/actions/${susp[0].id}/approve`).expect(201);
      expect((await ctx.prisma.fieldAgent.findUniqueOrThrow({ where: { code: 'AG-007' } })).status).toBe('SUSPENDED');
      const res = await ctx.http().post('/illico/agents/AG-007/cashout').send({ customerId: 'cust-01', amount: 10 }).expect(201);
      expect(res.body.status).toBe('BLOCKED');
    });

    it('rejecting a freeze releases held cashouts', async () => {
      await resetAndShield(ctx, true);
      const r = await runScenario(ctx, 'BASE');
      const freeze = await ctx.prisma.pendingAction.findFirstOrThrow({ where: { name: 'freeze_cluster' } });
      await ctx.http().post(`/actions/${freeze.id}/reject`).expect(201);
      const cos = await cashoutsOf(ctx, r);
      expect(cos.every((c) => c.status === 'COMPLETED')).toBe(true);
      expect(await ctx.prisma.customer.count({ where: { status: 'FROZEN' } })).toBe(0);
    });
  });

  it('9. EVASION without L1: 6 COMPLETED, no HOLD', async () => {
    await resetAndShield(ctx, true);
    const run = await runScenario(ctx, 'EVASION');
    const cos = await cashoutsOf(ctx, run);
    expect(cos).toHaveLength(6);
    expect(cos.every((c) => c.status === 'COMPLETED' && c.riskScore === 10)).toBe(true);
    expect((await ctx.http().get('/metrics')).body.lostAmount).toBe(1020);
    expect(await ctx.prisma.alert.count()).toBe(0);
  });

  it('10. learning: L1 proposed with 0 % false positives; after activation EVASION is stopped', async () => {
    await resetAndShield(ctx, true);
    await runScenario(ctx, 'EVASION');
    const l1 = await ctx.prisma.rule.findUniqueOrThrow({ where: { id: 'L1' } });
    expect(l1.active).toBe(false);
    expect(l1.weight).toBe(60);
    expect(JSON.parse(l1.definition)).toEqual({ metric: 'sync_cashout_accounts_2h', op: '>=', value: 2 });
    const bt = JSON.parse(l1.backtest!);
    expect(bt.falsePositiveRate).toBe(0);
    expect(bt.fraudTotal).toBe(6);
    expect(bt.fraudCaught).toBe(5);
    const act = await ctx.prisma.pendingAction.findFirstOrThrow({ where: { name: 'activate_rule' } });
    await ctx.http().post(`/actions/${act.id}/approve`).expect(201);
    expect((await ctx.prisma.rule.findUniqueOrThrow({ where: { id: 'L1' } })).active).toBe(true);

    const run2 = await runScenario(ctx, 'EVASION');
    const cos = await cashoutsOf(ctx, run2);
    expect(cos.filter((c) => c.status === 'COMPLETED').length).toBeLessThanOrEqual(1);
    expect(cos.filter((c) => c.status === 'HELD').length).toBeGreaterThanOrEqual(5);
    // the graph now links the mules together (cluster via synchronised cashouts)
    const alert = await ctx.prisma.alert.findFirstOrThrow({ where: { kind: 'TRANSACTION' } });
    expect(parseJson<string[]>(alert.clusterIds, []).length).toBeGreaterThanOrEqual(6);
    // no second proposal for the same rule
    expect(await ctx.prisma.rule.count({ where: { source: 'LEARNED' } })).toBe(1);
  });

  it('10b. rule proposals are validated server-side', async () => {
    const rules = ctx.app.get(RulesService);
    expect((await rules.propose({ label: 'bad', definition: { metric: 'role', op: '==', value: true }, weight: 20, rationale: 'x x x' })).ok).toBe(false);
    expect((await rules.propose({ label: 'heavy', definition: { metric: 'account_age_hours', op: '<', value: 168 }, weight: 90, rationale: 'x x x' })).ok).toBe(false);
    // a rule flagging every old account is rejected by the backtest (false positives > 5 %)
    const r = await rules.propose({ label: 'tout le monde', definition: { metric: 'account_age_hours', op: '>', value: 1 }, weight: 60, rationale: 'x x x' });
    expect(r.ok).toBe(false);
  });

  it('11. no seed cashout of the 15 normal customers reaches 40 (replayed at its own time), live ones neither', async () => {
    await resetAndShield(ctx, true);
    const snap = await ctx.app.get(RiskService).snapshot();
    const normal = snap.cashouts.filter((c) => /^cust-\d+$/.test(c.customerId));
    expect(normal).toHaveLength(30);
    for (const c of normal) {
      const e = evaluate(snap, { customerId: c.customerId, agentCode: c.agentCode!, amount: c.amount, asOf: c.createdAt });
      expect(e.score).toBeLessThanOrEqual(10);
    }
    for (let i = 1; i <= 15; i++) {
      const id = `cust-${String(i).padStart(2, '0')}`;
      const res = await ctx.http().post('/illico/agents/AG-002/cashout').send({ customerId: id, amount: 10 }).expect(201);
      expect(res.body.score).toBeLessThan(40);
      expect(res.body.status).toBe('COMPLETED');
    }
    expect((await ctx.http().get('/metrics')).body.falsePositives).toBe(0);
  });

  it('reset is refused-safe while a run is in progress and a second run gets 409', async () => {
    await resetAndShield(ctx, false);
    await ctx.http().post('/red/run').send({ variant: 'BASE' }).expect(201);
    await ctx.http().post('/red/run').send({ variant: 'EVASION' }).expect(409);
    await ctx.bg.idle();
  });
});
