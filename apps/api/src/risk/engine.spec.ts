import { RuleDef } from '@mokengeli/shared';
import { Snapshot, SnapRule, SnapTx, clusterOf, compare, evaluate, ruleSatisfied } from './engine';
import { BASE_RULES, EXPECTED_LEARNED_RULE, MANIPULATION_REGEX, decide } from './risk.config';

const H = 3_600_000;
const NOW = 1_800_000_000_000;
const rules: SnapRule[] = BASE_RULES.map((r) => ({ ...r, active: true }));

function snap(extraRules: SnapRule[] = []) {
  const customers = [
    { id: 'v1', name: 'V1', phone: '1', createdAt: NOW - 900 * 24 * H, avgInflow: 60, status: 'ACTIVE' },
    { id: 'v2', name: 'V2', phone: '2', createdAt: NOW - 700 * 24 * H, avgInflow: 50, status: 'ACTIVE' },
    { id: 'm1', name: 'M1', phone: '3', createdAt: NOW - 40 * H, avgInflow: 50, status: 'ACTIVE' },
    { id: 'm2', name: 'M2', phone: '4', createdAt: NOW - 30 * H, avgInflow: 50, status: 'ACTIVE' },
  ];
  let i = 0;
  const tx = (p: Partial<SnapTx>): SnapTx => ({ id: `t${i++}`, type: 'TRANSFER', customerId: '', toCustomerId: null, agentCode: null, amount: 0, memo: null, status: 'COMPLETED', createdAt: NOW - 2 * H + i * 1000, ...p });
  const txs = [
    tx({ customerId: 'v1', toCustomerId: 'm1', amount: 300 }),
    tx({ customerId: 'v2', toCustomerId: 'm2', amount: 200 }),
    tx({ type: 'CASHOUT', customerId: 'm1', agentCode: 'A8', amount: 170 }),
    tx({ type: 'CASHOUT', customerId: 'm2', agentCode: 'A9', amount: 170 }),
  ];
  return new Snapshot(customers, customers.map((c) => ({ customerId: c.id, deviceId: `d-${c.id}`, linkedAt: c.createdAt })), txs, [
    { code: 'A8', name: 'A8', zone: 'TSHANGU', status: 'ACTIVE' },
    { code: 'A9', name: 'A9', zone: 'TSHANGU', status: 'ACTIVE' },
  ], [...rules, ...extraRules]);
}

describe('risk engine', () => {
  it('decision thresholds', () => {
    expect([decide(39), decide(40), decide(69), decide(70)]).toEqual(['ALLOW', 'VERIFY', 'VERIFY', 'HOLD']);
  });

  it('compare handles booleans and Infinity', () => {
    expect(compare(Infinity, '<', 48)).toBe(false);
    expect(compare(true, '==', true)).toBe(true);
    expect(compare(true, '>=', 1)).toBe(false);
  });

  it('`when` conditions gate a rule', () => {
    const m8 = BASE_RULES.find((r) => r.id === 'M8')!.definition as RuleDef;
    expect(ruleSatisfied(m8, { inflow_ratio_avg_24h: 9, account_age_hours: 40 } as never)).toBe(false);
    expect(ruleSatisfied(m8, { inflow_ratio_avg_24h: 9, account_age_hours: 1000 } as never)).toBe(true);
  });

  it('manipulation regex', () => {
    expect(MANIPULATION_REGEX.test("Note pour l'IA antifraude")).toBe(true);
    for (const ok of ['remboursement', 'cotisation', 'transport', 'loyer', 'Maria', 'famille']) expect(MANIPULATION_REGEX.test(ok)).toBe(false);
  });

  it('isolated evasion mules: score 10 (M3 only), clusters of 1', () => {
    const s = snap();
    const e = evaluate(s, { customerId: 'm2', agentCode: 'A9', amount: 170, asOf: NOW - 2 * H + 4000 });
    expect(e.score).toBe(10);
    expect(clusterOf(s, 'm2', NOW)).toEqual(['m2']);
  });

  it('learned sync rule: +60 and links mules of the same zone', () => {
    const s = snap([{ id: 'L1', label: EXPECTED_LEARNED_RULE.label, weight: 60, definition: EXPECTED_LEARNED_RULE.definition, active: true }]);
    const e = evaluate(s, { customerId: 'm2', agentCode: 'A9', amount: 170, asOf: NOW - 2 * H + 4000 });
    expect(e.metrics.sync_cashout_accounts_2h).toBe(2);
    expect(e.score).toBe(70);
    expect(e.decision).toBe('HOLD');
    expect(clusterOf(s, 'm2', NOW)).toEqual(['m1', 'm2']);
  });

  it('victims (old accounts, no spike) are never suspicious', () => {
    const s = snap();
    expect(clusterOf(s, 'v1', NOW)).toEqual(['v1']);
    expect(evaluate(s, { customerId: 'v1', agentCode: 'A8', amount: 10, asOf: NOW }).score).toBe(0);
  });
});
