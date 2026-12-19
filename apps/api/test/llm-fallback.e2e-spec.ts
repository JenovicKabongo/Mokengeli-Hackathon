import { parseJson } from '../src/common/json';
import { Ctx, cashoutsOf, createApp, resetAndShield, runScenario } from './helpers';

/** §15.12 — LLM_ENABLED=true with an invalid key: same functional result through the fallback. */
describe('LLM enabled with an invalid key', () => {
  let ctx: Ctx;
  const saved = { ...process.env };
  beforeAll(async () => {
    process.env.LLM_ENABLED = 'true';
    process.env.LLM_API_KEY = 'sk-ant-invalid-key-for-tests';
    process.env.LLM_TIMEOUT_MS = '4000';
    ctx = await createApp();
  });
  afterAll(async () => {
    await ctx.bg.idle();
    await ctx.app.close();
    process.env = saved;
  });

  it('12. BASE with shield ON gives the same result as without LLM', async () => {
    await resetAndShield(ctx, true);
    expect((await ctx.http().get('/demo/state')).body.llmEnabled).toBe(true);
    const run = await runScenario(ctx, 'BASE');
    const cos = await cashoutsOf(ctx, run);
    expect(cos.map((c) => c.riskScore)).toEqual([100, 65, 65, 95]);
    expect(cos.every((c) => c.status === 'HELD')).toBe(true);
    const alert = await ctx.prisma.alert.findFirstOrThrow({ where: { kind: 'TRANSACTION' } });
    expect(alert.manipulationAttempt).toBe(true);
    expect(alert.explanation).toContain('Réseau de 4 comptes');
    const ev = await ctx.prisma.event.findFirstOrThrow({ where: { type: 'CLUSTER_DETECTED' } });
    expect(parseJson<{ customerIds: string[] }>(ev.payload, { customerIds: [] }).customerIds).toHaveLength(4);
    expect(await ctx.prisma.pendingAction.count({ where: { name: 'freeze_cluster', status: 'PENDING' } })).toBe(1);
    expect(await ctx.prisma.pendingAction.count({ where: { name: 'suspend_agent_float', status: 'PENDING' } })).toBe(1);
    const jonathan = await ctx.prisma.notification.findMany({ where: { targetId: 'cust-jonathan' } });
    expect(jonathan.map((n) => n.channel)).toEqual(['EMAIL']);

    const freeze = await ctx.prisma.pendingAction.findFirstOrThrow({ where: { name: 'freeze_cluster' } });
    await ctx.http().post(`/actions/${freeze.id}/approve`).expect(201);
    expect((await ctx.http().get('/metrics')).body.savedAmount).toBe(1300);
  });
});
