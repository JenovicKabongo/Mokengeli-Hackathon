import { useCallback, useEffect, useState } from 'react';
import type { AlertDto, DemoStateDto, GraphDto, MetricsDto, RuleDto, StreamEvent } from '@mokengeli/shared';
import { api } from '../api';
import { useDebounced, useStream } from '../hooks/useStream';
import KpiBar from '../components/KpiBar';
import RedPanel, { RedControls } from '../components/RedPanel';
import NetworkGraph from '../components/NetworkGraph';
import AlertCard from '../components/AlertCard';
import RuleProposalCard from '../components/RuleProposalCard';
import Timeline from '../components/Timeline';
import { ThemeToggle } from '../theme';
import { PHONES, phonePath } from '../phones';

type Tab = 'cases' | 'log';

/** Header menu: each phone opens in its own browser tab. */
function PhonesMenu({ unseen, onOpen }: { unseen: boolean; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [open]);
  return (
    <div className="relative">
      <button
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
          onOpen();
        }}
        className="relative rounded-lg border border-slate-700 px-3 py-1.5 text-sm font-medium text-slate-200 hover:bg-slate-800"
      >
        📱 Téléphones ▾
        {unseen && <span className="pulse-dot absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-emerald-400" />}
      </button>
      {open && (
        <div className="pop absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-xl">
          <div className="border-b border-slate-800 px-4 py-2 text-xs text-slate-400">Chaque téléphone s'ouvre dans un nouvel onglet</div>
          {PHONES.map((p) => (
            <a key={p.id} href={phonePath(p)} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-800">
              <span className="text-xl">{p.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-50">{p.name}</span>
                <span className="block text-xs text-slate-400">
                  {p.role} · {p.channel}
                </span>
              </span>
              <span className="text-slate-500">↗</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function Switch({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-center gap-2 text-sm font-medium text-slate-300">
      <span className={`relative h-6 w-11 rounded-full transition ${on ? 'bg-emerald-500' : 'bg-slate-700'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
      {label}
    </button>
  );
}

export default function Dashboard() {
  const [state, setState] = useState<DemoStateDto | null>(null);
  const [metrics, setMetrics] = useState<MetricsDto | null>(null);
  const [graph, setGraph] = useState<GraphDto>({ nodes: [], edges: [] });
  const [alerts, setAlerts] = useState<AlertDto[]>([]);
  const [rules, setRules] = useState<RuleDto[]>([]);
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [tab, setTab] = useState<Tab>('cases');
  const [unseenPhone, setUnseenPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [s, m, g, a, r] = await Promise.all([api.state(), api.metrics(), api.graph(), api.alerts(), api.rules()]);
    setState(s);
    setMetrics(m);
    setGraph(g);
    setAlerts(a);
    setRules(r.filter((x) => x.source === 'LEARNED'));
  }, []);
  const refreshSoon = useDebounced(() => void refresh().catch(() => undefined), 300);

  const connected = useStream((e) => {
    if (e.type === 'DEMO_RESET') {
      setEvents([e]);
      setUnseenPhone(false);
    } else setEvents((l) => [e, ...l].slice(0, 300));
    if (e.type === 'GUARDIAN_NOTIFIED') setUnseenPhone(true);
    if (e.type === 'ACTION_PENDING_APPROVAL' || e.type === 'RULE_PROPOSED') setTab('cases');
    refreshSoon();
  });

  // Initial load, and full reload each time the live stream (re)connects (e.g. after an API restart).
  const API_DOWN = 'API injoignable';
  useEffect(() => {
    let alive = true;
    refresh()
      .then(() => alive && setToast((t) => (t?.startsWith(API_DOWN) ? null : t)))
      .catch((e: Error) => alive && setToast(`${API_DOWN} : ${e.message}`));
    void api.events().then((l) => alive && setEvents(l)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [refresh, connected]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setToast((e as Error).message);
      setTimeout(() => setToast(null), 4000);
    } finally {
      setBusy(false);
      refreshSoon();
    }
  };

  const pendingCount =
    alerts.reduce((n, a) => n + a.actions.filter((x) => x.status === 'PENDING').length, 0) + rules.filter((r) => !r.active && r.pendingActionId).length;
  const sortedAlerts = [...alerts].sort((a, b) => {
    const pa = a.actions.some((x) => x.status === 'PENDING') ? 0 : 1;
    const pb = b.actions.some((x) => x.status === 'PENDING') ? 0 : 1;
    if (pa !== pb) return pa - pb;
    if (a.kind !== b.kind) return a.kind === 'TRANSACTION' ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
  const pendingRules = rules.filter((r) => !r.active && r.pendingActionId);
  const otherRules = rules.filter((r) => !(!r.active && r.pendingActionId));

  const tabBtn = (id: Tab, label: string, badge?: React.ReactNode) => (
    <button
      onClick={() => setTab(id)}
      className={`relative flex flex-1 items-center justify-center gap-2 border-b-2 px-2 py-3 text-sm font-semibold transition ${
        tab === id ? 'border-sky-400 text-slate-50' : 'border-transparent text-slate-400 hover:text-slate-200'
      }`}
    >
      {label}
      {badge}
    </button>
  );

  return (
    <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
      {/* ---------- header */}
      <header className="relative z-30 border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur lg:px-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl">🛡</span>
            <span className="text-lg font-bold tracking-wide text-slate-50">MOKENGELI</span>
          </div>
          <RedControls state={state} busy={busy} onRun={(v) => act(() => api.run(v))} onReset={() => act(() => api.reset())} />
          <div className="ml-auto flex items-center gap-5">
            <Switch label="Bouclier" on={!!state?.shield} onClick={() => act(() => api.shield(!state?.shield))} />
            {state && (
              <span
                title={state.llmEnabled ? 'Clé API configurée : explications et règles rédigées par l’IA' : 'Aucune clé API configurée : le blocage et les explications restent automatiques'}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${state.llmEnabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}
              >
                {state.llmEnabled ? '✨ IA active' : 'Mode sans IA'}
              </span>
            )}
            <PhonesMenu unseen={unseenPhone} onOpen={() => setUnseenPhone(false)} />
            <ThemeToggle />
            <span className={`h-2.5 w-2.5 rounded-full ${connected ? 'bg-emerald-400' : 'pulse-dot bg-rose-500'}`} title={connected ? 'Temps réel connecté' : 'Reconnexion…'} />
          </div>
        </div>
        <div className="mt-2.5 min-h-[28px]">
          <RedPanel state={state} events={events} />
        </div>
      </header>

      {/* ---------- body */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 lg:flex-row lg:px-6">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
          <KpiBar metrics={metrics} />
          <section className="h-[60vh] min-h-[360px] overflow-hidden rounded-xl border border-slate-800 bg-slate-950 lg:h-auto lg:flex-1">
            <NetworkGraph graph={graph} />
          </section>
        </main>

        <aside className="flex min-h-[560px] flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40 lg:w-[400px] lg:min-h-0 xl:w-[440px]">
          <nav className="flex border-b border-slate-800 px-2">
            {tabBtn(
              'cases',
              'À valider',
              pendingCount > 0 ? <span className="rounded-full bg-rose-500 px-1.5 text-xs font-bold text-white">{pendingCount}</span> : null,
            )}
            {tabBtn('log', 'Journal')}
          </nav>

          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
            {tab === 'cases' && (
              <div className="space-y-3">
                {pendingRules.map((r) => (
                  <RuleProposalCard key={r.id} rule={r} onActivate={(id) => act(() => api.approve(id))} />
                ))}
                {sortedAlerts.map((a) => (
                  <AlertCard key={a.id} alert={a} onApprove={(id) => act(() => api.approve(id))} onReject={(id) => act(() => api.reject(id))} />
                ))}
                {otherRules.map((r) => (
                  <RuleProposalCard key={r.id} rule={r} onActivate={(id) => act(() => api.approve(id))} />
                ))}
                {alerts.length === 0 && rules.length === 0 && (
                  <div className="flex flex-col items-center gap-2 py-16 text-center text-slate-500">
                    <div className="text-4xl">✅</div>
                    <div>Aucune alerte</div>
                    <div className="text-sm">Les actions proposées par l'agent Bleu apparaîtront ici pour validation.</div>
                  </div>
                )}
              </div>
            )}

            {tab === 'log' && (
              <div className="h-full min-h-[400px]">
                <Timeline events={events} />
              </div>
            )}
          </div>
        </aside>
      </div>

      {toast && <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-rose-600 px-4 py-2 text-sm text-white shadow-xl">{toast}</div>}
    </div>
  );
}
