import type { RuleDef, RuleDto } from '@mokengeli/shared';

const METRIC_FR: Record<string, string> = {
  account_age_hours: 'âge du compte (h)',
  passthrough_ratio_24h: "part de l'argent reçu qui ressort en 24 h",
  distinct_senders_24h: 'expéditeurs différents en 24 h',
  inflow_ratio_avg_24h: 'reçu 24 h / moyenne',
  rebind_age_hours: 'heures depuis la re-liaison',
  cluster_size: 'taille du groupe lié',
  manipulation_memo_7d: "motif manipulant l'IA",
  sync_cashout_accounts_2h: 'comptes suspects retirant dans la même zone en 2 h',
};
const OP: Record<string, string> = { '<': '<', '<=': '≤', '>': '>', '>=': '≥', '==': '=' };

export function describe(def: RuleDef) {
  const s = `${METRIC_FR[def.metric] ?? def.metric} ${OP[def.op]} ${def.value}`;
  return def.when?.length ? `${s} (si ${def.when.map((c) => `${METRIC_FR[c.metric] ?? c.metric} ${OP[c.op]} ${c.value}`).join(' et ')})` : s;
}

export default function RuleProposalCard({ rule, onActivate }: { rule: RuleDto; onActivate: (actionId: string) => void }) {
  const bt = rule.backtest;
  return (
    <article className={`pop rounded-xl border bg-slate-900 p-4 ${rule.pendingActionId && !rule.active ? 'border-sky-500/50' : 'border-slate-800'}`}>
      <div className="flex items-start gap-3">
        <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-sm font-bold text-sky-300 ring-1 ring-sky-500/40">{rule.id}</span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-slate-50">{rule.label}</div>
          <div className="mt-1 text-sm text-slate-400">
            Si {describe(rule.definition)} → <b className="text-slate-200">+{rule.weight}</b> au score
          </div>
        </div>
      </div>
      {bt && (
        <div className="mt-3 grid grid-cols-2 gap-2 text-center">
          <div className="rounded-lg bg-slate-800 py-2">
            <div className="text-lg font-bold text-emerald-400">
              {bt.fraudCaught}/{bt.fraudTotal}
            </div>
            <div className="text-xs text-slate-400">fraudes repérées</div>
          </div>
          <div className="rounded-lg bg-slate-800 py-2">
            <div className={`text-lg font-bold ${bt.falsePositiveRate === 0 ? 'text-emerald-400' : 'text-amber-300'}`}>{Math.round(bt.falsePositiveRate * 100)} %</div>
            <div className="text-xs text-slate-400">faux positifs</div>
          </div>
        </div>
      )}
      <div className="mt-3">
        {rule.active ? (
          <div className="text-sm font-semibold text-emerald-400">✔ Règle active</div>
        ) : rule.pendingActionId ? (
          <button className="w-full rounded-lg bg-emerald-600 py-2 text-sm font-semibold text-slate-50 hover:bg-emerald-500" onClick={() => onActivate(rule.pendingActionId!)}>
            Activer la règle
          </button>
        ) : (
          <div className="text-sm text-slate-500">Proposition refusée</div>
        )}
      </div>
    </article>
  );
}
