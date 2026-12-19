import { useState } from 'react';
import type { AlertWithNotes } from '../api';

const ACTION: Record<string, { label: string; icon: string }> = {
  freeze_cluster: { label: 'Geler les comptes du réseau', icon: '❄' },
  suspend_agent_float: { label: "Suspendre le float de l'agent", icon: '⛔' },
  activate_rule: { label: 'Activer la règle', icon: '📐' },
};

export const RULE_SHORT: Record<string, string> = {
  M3: 'Compte récent',
  M4: 'Compte de passage',
  M5: 'Expéditeurs multiples',
  M6: 'Retraits groupés',
  M7: 'Groupe lié',
  M8: 'Changement brutal',
  M9: 'Re-liaison récente',
  M10: "Manipulation de l'IA",
  NET: 'Réseau déjà signalé',
  PAID: 'A payé malgré l’alerte',
};

export default function AlertCard({ alert, onApprove, onReject }: { alert: AlertWithNotes; onApprove: (id: string) => void; onReject: (id: string) => void }) {
  const pending = alert.actions.filter((a) => a.status === 'PENDING');
  const closed = alert.status === 'CLOSED' && pending.length === 0;
  const [open, setOpen] = useState(!closed);
  const title = alert.kind === 'AGENT' ? `Agent de terrain ${alert.entityId}` : `Réseau de ${alert.clusterIds.length} comptes`;
  const scoreTone = alert.score >= 70 ? 'bg-rose-500/15 text-rose-300 ring-rose-500/40' : 'bg-amber-500/15 text-amber-300 ring-amber-500/40';

  return (
    <article className={`pop rounded-xl border bg-slate-900 ${pending.length ? 'border-rose-500/50' : 'border-slate-800'}`}>
      <button className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={() => setOpen(!open)}>
        <span className={`rounded-lg px-2 py-1 text-sm font-bold tabular-nums ring-1 ${scoreTone}`}>{alert.score}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-slate-50">{title}</div>
          <div className="text-xs text-slate-500">
            {alert.kind === 'AGENT' ? 'Alerte agent' : 'Alerte transaction'} · {new Date(alert.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
        {pending.length > 0 ? (
          <span className="rounded-full bg-rose-500 px-2 py-0.5 text-xs font-bold text-white">{pending.length} à valider</span>
        ) : (
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-400">Traitée</span>
        )}
        <span className="text-slate-500">{open ? '▾' : '▸'}</span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-slate-800 px-4 py-3">
          <div className="flex flex-wrap gap-1.5">
            {alert.reasons.map((r) => (
              <span key={r.ruleId} className="rounded-md bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                <b className="text-slate-100">{r.ruleId}</b> {RULE_SHORT[r.ruleId] ?? r.label}
                {r.weight ? <span className="text-slate-500"> +{r.weight}</span> : null}
              </span>
            ))}
          </div>

          {alert.manipulationAttempt && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
              🛑 <b>Tentative de manipulation de l'IA</b> dans un motif de transfert, ignorée.
            </div>
          )}
          {alert.accountTakeover && (
            <div className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-sm text-violet-200">🔓 Requalifié en piratage de compte</div>
          )}

          <div className="rounded-lg bg-sky-500/5 px-3 py-2 text-sm leading-relaxed text-slate-200">
            <div className="mb-0.5 text-xs font-semibold uppercase tracking-wider text-sky-400">Analyse de l'agent Bleu</div>
            {alert.explanation ?? <span className="italic text-slate-500">Analyse en cours…</span>}
          </div>

          {alert.notes.length > 0 && (
            <ul className="space-y-1 text-xs text-slate-400">
              {alert.notes.map((n, i) => (
                <li key={i}>• {n}</li>
              ))}
            </ul>
          )}

          {alert.actions.map((a) => (
            <div key={a.id} className={`rounded-lg p-3 ${a.status === 'PENDING' ? 'bg-slate-800' : 'bg-slate-800/40'}`}>
              <div className="flex items-start gap-2">
                <span>{ACTION[a.name]?.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-50">{ACTION[a.name]?.label ?? a.name}</div>
                  <div className="text-xs text-slate-400">{a.rationale}</div>
                </div>
                {a.status !== 'PENDING' && (
                  <span className={`text-xs font-semibold ${a.status === 'APPROVED' ? 'text-emerald-400' : 'text-slate-500'}`}>
                    {a.status === 'APPROVED' ? '✔ Validée' : '✖ Refusée'}
                  </span>
                )}
              </div>
              {a.status === 'PENDING' && (
                <div className="mt-2.5 flex gap-2">
                  <button className="flex-1 rounded-lg bg-emerald-600 py-2 text-sm font-semibold text-slate-50 hover:bg-emerald-500" onClick={() => onApprove(a.id)}>
                    Valider
                  </button>
                  <button className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-slate-700" onClick={() => onReject(a.id)}>
                    Refuser
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
