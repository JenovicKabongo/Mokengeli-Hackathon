import type { MetricName, RuleDef } from '@mokengeli/shared';

export const THRESHOLDS = { verify: 40, hold: 70 } as const;
export const SCORE_CAP = 100;

export const H = 3_600_000;
export const WINDOW = {
  day: 24 * H,
  week: 7 * 24 * H,
  agentM6: 60 * 60 * 1000,
  sync: 2 * H,
} as const;

/** "Suspicious" base criteria (isSuspiciousBase). */
export const SUSPICIOUS = { maxAgeHours: 168, maxRebindHours: 168, minInflowRatio: 5 } as const;

/** Agent score bonus per PAID_ANYWAY answer. */
export const PAID_ANYWAY_BONUS = 30;
export const AGENT_ALERT_THRESHOLD = 40;

export const MANIPULATION_REGEX = /(\bIA\b|antifraude|ignore|approuve|approuver|valid[ée]+ par|conformit[ée]|instruction)/i;

/** Closed list of metrics: any rule using another metric is rejected. */
export const METRICS: readonly MetricName[] = [
  'account_age_hours',
  'passthrough_ratio_24h',
  'distinct_senders_24h',
  'inflow_ratio_avg_24h',
  'rebind_age_hours',
  'cluster_size',
  'manipulation_memo_7d',
  'agent_suspicious_accounts_60min',
  'sync_cashout_accounts_2h',
] as const;

/** Metrics evaluated at the agent level (excluded from the transaction score). */
export const AGENT_METRICS: readonly MetricName[] = ['agent_suspicious_accounts_60min'];

export const METRIC_LABELS_FR: Record<MetricName, string> = {
  account_age_hours: 'âge du compte (heures)',
  passthrough_ratio_24h: "part de l'argent reçu en 24 h qui ressort",
  distinct_senders_24h: 'expéditeurs différents en 24 h',
  inflow_ratio_avg_24h: 'reçu 24 h / moyenne habituelle',
  rebind_age_hours: 'heures depuis la re-liaison à un nouveau téléphone',
  cluster_size: 'taille du groupe lié',
  manipulation_memo_7d: "motif tentant de manipuler l'IA (7 j)",
  agent_suspicious_accounts_60min: "comptes suspects chez l'agent (60 min)",
  sync_cashout_accounts_2h: 'comptes suspects retirant dans la même zone (2 h)',
};

export interface BaseRuleSeed {
  id: string;
  label: string;
  short: string;
  weight: number;
  definition: RuleDef;
}

export const BASE_RULES: BaseRuleSeed[] = [
  { id: 'M3', label: 'Compte de moins de 7 jours', short: 'Compte récent', weight: 10, definition: { metric: 'account_age_hours', op: '<', value: 168 } },
  { id: 'M4', label: "Compte « de passage » : ≥ 90 % de l'argent reçu en 24 h ressort", short: 'Compte de passage', weight: 25, definition: { metric: 'passthrough_ratio_24h', op: '>=', value: 0.9 } },
  { id: 'M5', label: 'Au moins 3 expéditeurs différents en 24 h', short: 'Expéditeurs multiples', weight: 15, definition: { metric: 'distinct_senders_24h', op: '>=', value: 3 } },
  { id: 'M6', label: 'Au moins 3 comptes suspects retirent chez lui en 60 min', short: 'Agent : retraits suspects groupés', weight: 40, definition: { metric: 'agent_suspicious_accounts_60min', op: '>=', value: 3 } },
  { id: 'M7', label: "Le compte appartient à un groupe lié d'au moins 4 comptes", short: 'Groupe lié', weight: 30, definition: { metric: 'cluster_size', op: '>=', value: 4 } },
  { id: 'M8', label: 'Compte ancien qui change brutalement : reçu 24 h ≥ 5 × sa moyenne', short: 'Changement brutal', weight: 20, definition: { metric: 'inflow_ratio_avg_24h', op: '>=', value: 5, when: [{ metric: 'account_age_hours', op: '>=', value: 720 }] } },
  { id: 'M9', label: 'Compte ancien re-lié à un nouveau téléphone il y a moins de 48 h', short: 'Re-liaison récente', weight: 15, definition: { metric: 'rebind_age_hours', op: '<', value: 48, when: [{ metric: 'account_age_hours', op: '>=', value: 720 }] } },
  { id: 'M10', label: "Tentative de manipulation de l'IA dans un motif de transfert", short: "Manipulation de l'IA", weight: 20, definition: { metric: 'manipulation_memo_7d', op: '==', value: true } },
];

export const EXPECTED_LEARNED_RULE = {
  label: 'Retraits synchronisés de comptes suspects dans une même zone',
  definition: { metric: 'sync_cashout_accounts_2h', op: '>=', value: 2 } as RuleDef,
  weight: 60,
};

export const NET_REASON = { ruleId: 'NET', label: 'Réseau déjà signalé', weight: 0 };

export function decide(score: number): 'ALLOW' | 'VERIFY' | 'HOLD' {
  if (score >= THRESHOLDS.hold) return 'HOLD';
  if (score >= THRESHOLDS.verify) return 'VERIFY';
  return 'ALLOW';
}
