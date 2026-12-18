import type { DemoStateDto, StreamEvent } from '@mokengeli/shared';

/** Red agent controls (compact toolbar). */
export function RedControls({
  state,
  busy,
  onRun,
  onReset,
}: {
  state: DemoStateDto | null;
  busy: boolean;
  onRun: (v: 'BASE' | 'EVASION') => void;
  onReset: () => void;
}) {
  const running = !!state?.runningScenario;
  const btn = 'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="mr-1 hidden text-sm font-semibold text-rose-400 xl:inline">Agent Rouge</span>
      <button className={`${btn} bg-rose-600 text-white hover:bg-rose-500`} disabled={running || busy} onClick={() => onRun('BASE')}>
        ▶ Réseau de mules
      </button>
      <button className={`${btn} bg-orange-500 text-white hover:bg-orange-400`} disabled={running || busy} onClick={() => onRun('EVASION')}>
        ▶ Évasion
      </button>
      <button className={`${btn} border border-slate-700 text-slate-300 hover:bg-slate-800`} disabled={busy} onClick={onReset} title="Réinitialiser la démo">
        ⟲ <span className="hidden sm:inline">Réinitialiser</span>
      </button>
    </div>
  );
}

/** One-line progress of the current / last scenario. */
export default function RedPanel({ state, events }: { state: DemoStateDto | null; events: StreamEvent[] }) {
  const running = state?.runningScenario;
  const lastRun = events.find((e) => e.type === 'SCENARIO_STARTED');
  if (!lastRun) {
    return <div className="text-sm text-slate-500">Aucune attaque lancée. Choisissez un scénario de l'agent Rouge.</div>;
  }
  const ofRun = events.filter((e) => e.scenarioRunId === lastRun.scenarioRunId);
  const phase = ofRun.find((e) => e.type === 'SCENARIO_PHASE');
  const step = ofRun.find((e) => e.type === 'SCENARIO_STEP');
  const ended = ofRun.find((e) => e.type === 'SCENARIO_ENDED');
  const passed = ended ? ((ended.payload.passed as number) ?? 0) : 0;

  return (
    <div className="flex min-w-0 items-center gap-3 text-sm">
      {running ? (
        <span className="flex shrink-0 items-center gap-2 rounded-full bg-rose-500/15 px-3 py-1 font-semibold text-rose-300">
          <span className="pulse-dot h-2 w-2 rounded-full bg-rose-400" /> {lastRun.summary}
        </span>
      ) : ended ? (
        <span className={`shrink-0 rounded-full px-3 py-1 font-semibold ${passed > 0 ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
          {passed > 0 ? '✖' : '✔'} {ended.summary}
        </span>
      ) : null}
      {running && phase && <span className="hidden shrink-0 font-medium text-slate-200 md:inline">{phase.summary}</span>}
      {running && step && <span className="truncate text-slate-400">· {step.summary}</span>}
    </div>
  );
}
