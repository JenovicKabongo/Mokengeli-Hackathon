/**
 * Exact seed of §3. Deterministic (fixed PRNG seed); timestamps are relative to `now`.
 * Shared by prisma/seed.ts and POST /demo/reset.
 */
import { PrismaClient } from '@prisma/client';
import { BASE_RULES } from '../risk/risk.config';

const H = 3_600_000;
const D = 24 * H;

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SeedCustomer {
  id: string;
  name: string;
  role: string;
  phone: string;
  balance: number;
  avgInflow: number;
  ageDays: number;
  device: string;
  lang: string;
}

export const AGENTS = [
  { code: 'AG-001', name: 'Agent Limete', zone: 'AUTRE' },
  { code: 'AG-002', name: 'Agent Gombe', zone: 'AUTRE' },
  { code: 'AG-003', name: 'Agent Matete', zone: 'AUTRE' },
  { code: 'AG-007', name: 'Agent Masina', zone: 'TSHANGU' },
  { code: 'AG-008', name: 'Agent Kimbanseke', zone: 'TSHANGU' },
  { code: 'AG-009', name: "Agent N'djili", zone: 'TSHANGU' },
  { code: 'AG-010', name: "Agent N'sele", zone: 'TSHANGU' },
];

const EXTRA_VICTIMS = ['Mbuyi T.', 'Kalala P.', 'Nsimba J.', 'Ilunga D.', 'Mukendi R.', 'Lukusa F.'];
const NORMAL_NAMES = [
  'Amani K.', 'Bijou M.', 'Christian L.', 'Divine N.', 'Esther B.', 'Fiston K.', 'Gloire M.', 'Huguette T.',
  'Isaac P.', 'Josée K.', 'Kevin M.', 'Laetitia N.', 'Merveille B.', 'Nathan I.', 'Orphée L.',
];
const SAFE_MEMOS = ['loyer', 'courses', 'famille', 'transport', 'cotisation', 'remboursement', null];

/** Fictitious e-mail address: "Jonathan B." -> jonathan.b@exemple.cd */
export function emailOf(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .trim()
    .replace(/\s+/g, '.');
  return `${slug}@exemple.cd`;
}

export function buildCustomers(): SeedCustomer[] {
  const rng = mulberry32(7);
  const list: SeedCustomer[] = [
    { id: 'victim-papy', name: 'Papy M.', role: 'VICTIM', phone: '+243810000101', balance: 800, avgInflow: 60, ageDays: 900, device: 'dev-papy', lang: 'fr' },
    { id: 'victim-grace', name: 'Grâce N.', role: 'VICTIM', phone: '+243810000102', balance: 600, avgInflow: 50, ageDays: 700, device: 'dev-grace', lang: 'fr' },
    { id: 'victim-heritier', name: 'Héritier K.', role: 'VICTIM', phone: '+243810000103', balance: 500, avgInflow: 40, ageDays: 500, device: 'dev-heritier', lang: 'fr' },
  ];
  EXTRA_VICTIMS.forEach((name, i) => {
    const n = i + 4;
    list.push({ id: `victim-v${n}`, name, role: 'VICTIM', phone: `+24381000010${n}`, balance: 600, avgInflow: 50, ageDays: 300 + i * 100, device: `dev-v${n}`, lang: 'fr' });
  });
  list.push({ id: 'cust-jonathan', name: 'Jonathan B.', role: 'CUSTOMER', phone: '+243810000201', balance: 60, avgInflow: 40, ageDays: 730, device: 'dev-jonathan', lang: 'fr' });
  NORMAL_NAMES.forEach((name, i) => {
    const n = String(i + 1).padStart(2, '0');
    list.push({
      id: `cust-${n}`,
      name,
      role: 'CUSTOMER',
      phone: `+2438100003${n}`,
      balance: 100 + Math.round(rng() * 800),
      avgInflow: 20 + Math.round(rng() * 60),
      ageDays: 30 + Math.round(rng() * 370),
      device: `dev-cust-${n}`,
      lang: 'fr',
    });
  });
  return list;
}

interface NoiseTx {
  type: 'TRANSFER' | 'CASHOUT';
  customerId: string;
  toCustomerId?: string;
  agentCode?: string;
  amount: number;
  memo: string | null;
  at: number;
}

/**
 * Noise history for normal customers (30 days). Constraints that keep it realistic AND benign:
 * - recent (24 h) inflow of a customer never exceeds 2 × avgInflow;
 * - a customer never cashes out within 24 h after receiving money (no "pass-through" pattern).
 */
export function buildNoise(now: number, customers: SeedCustomer[]): NoiseTx[] {
  const rng = mulberry32(42);
  const normals = customers.filter((c) => c.id.startsWith('cust-') && /^cust-\d+$/.test(c.id));
  const pick = <T>(arr: T[]) => arr[Math.floor(rng() * arr.length)];
  const out: NoiseTx[] = [];
  const inflowsOf = (id: string) => out.filter((t) => t.type === 'TRANSFER' && t.toCustomerId === id);

  let guard = 0;
  while (out.filter((t) => t.type === 'TRANSFER').length < 60 && guard++ < 10_000) {
    const from = pick(normals);
    const to = pick(normals);
    if (from.id === to.id) continue;
    const amount = 5 + Math.round(rng() * 75);
    // ~15 % of the transfers happen during the last 24 h
    const recent = rng() < 0.15;
    const at = recent ? now - (1 + rng() * 22) * H : now - (1.2 + rng() * 28.5) * D;
    const in24 = inflowsOf(to.id).filter((t) => Math.abs(t.at - at) < D).reduce((a, t) => a + t.amount, 0);
    if (in24 + amount > 2 * to.avgInflow) continue;
    out.push({ type: 'TRANSFER', customerId: from.id, toCustomerId: to.id, amount, memo: pick(SAFE_MEMOS), at });
  }
  guard = 0;
  let cashouts = 0;
  while (cashouts < 30 && guard++ < 10_000) {
    const c = pick(normals);
    const recent = rng() < 0.2;
    const at = recent ? now - (0.5 + rng() * 20) * H : now - (1.2 + rng() * 28.5) * D;
    const receivedBefore = inflowsOf(c.id).some((t) => t.at <= at && t.at > at - D);
    if (receivedBefore) continue;
    out.push({ type: 'CASHOUT', customerId: c.id, agentCode: pick(['AG-001', 'AG-002', 'AG-003']), amount: 10 + Math.round(rng() * 90), memo: null, at });
    cashouts++;
  }
  return out;
}

export async function seedDatabase(prisma: PrismaClient, now = Date.now()): Promise<void> {
  await prisma.$transaction([
    prisma.event.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.pendingAction.deleteMany(),
    prisma.alert.deleteMany(),
    prisma.transaction.deleteMany(),
    prisma.deviceLink.deleteMany(),
    prisma.customer.deleteMany(),
    prisma.fieldAgent.deleteMany(),
    prisma.rule.deleteMany(),
  ]);

  const customers = buildCustomers();
  const noise = buildNoise(now, customers);
  let k = 0;
  await prisma.$transaction([
    prisma.customer.createMany({
      data: customers.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        email: emailOf(c.name),
        lang: c.lang,
        balance: c.balance,
        avgInflow: c.avgInflow,
        role: c.role,
        createdAt: new Date(now - c.ageDays * D),
      })),
    }),
    prisma.deviceLink.createMany({
      data: customers.map((c) => ({ deviceId: c.device, customerId: c.id, active: true, linkedAt: new Date(now - c.ageDays * D) })),
    }),
    prisma.fieldAgent.createMany({ data: AGENTS.map((a) => ({ ...a, float: 5000 })) }),
    prisma.rule.createMany({
      data: BASE_RULES.map((r) => ({ id: r.id, label: r.label, weight: r.weight, definition: JSON.stringify(r.definition), source: 'BASE', active: true })),
    }),
    prisma.transaction.createMany({
      data: noise.map((t) => ({
        id: `seed-${String(k++).padStart(3, '0')}`,
        type: t.type,
        customerId: t.customerId,
        toCustomerId: t.toCustomerId ?? null,
        agentCode: t.agentCode ?? null,
        amount: t.amount,
        memo: t.memo,
        status: 'COMPLETED',
        createdAt: new Date(t.at),
        resolvedAt: new Date(t.at),
      })),
    }),
  ]);
}
