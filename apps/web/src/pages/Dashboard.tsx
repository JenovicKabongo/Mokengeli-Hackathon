import { useCallback, useEffect, useState } from 'react';
import type { DemoStateDto, GraphDto, MetricsDto, RuleDto, StreamEvent } from '@mokengeli/shared';
import { AlertWithNotes, api } from '../api';
import { useDebounced, useStream } from '../hooks/useStream';
import KpiBar from '../components/KpiBar';
import RedPanel, { RedControls } from '../components/RedPanel';
import NetworkGraph from '../components/NetworkGraph';
import AlertCard from '../components/AlertCard';
import RuleProposalCard from '../components/RuleProposalCard';
import Timeline from '../components/Timeline';
import PhoneSimulator from '../components/PhoneSimulator';
import QrPanel from '../components/QrPanel';

type Tab = 'cases' | 'phones' | 'log';
const PHONES = [
  { id: 'AG-007', label: 'Agent AG-007', owner: '🏪 Agent Masina · AG-007' },
  { id: 'victim-papy', label: 'Papy (victime)', owner: '👤 Papy M.' },
  { id: 'cust-jonathan', label: 'Jonathan (app)', owner: '👤 Jonathan B.' },
  { id: 'cust-sarah', label: 'Sarah (SMS)', owner: '💬 Sarah L. · SMS' },
];

function Switch({ label, on, disabled, hint, onClick }: { label: string; on: boolean; disabled?: boolean; hint?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={disabled} title={hint} className="flex items-center gap-2 text-sm font-medium text-slate-300 disabled:cursor-not-allowed disabled:opacity-40">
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
  const [alerts, setAlerts] = useState<AlertWithNotes[]>([]);
  const [rules, setRules] = useState<RuleDto[]>([]);
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [phoneTick, setPhoneTick] = useState(0);
  const [phone, setPhone] = useState(PHONES[0].id);
  const [tab, setTab] = useState<Tab>('cases');
  const [unseenPhone, setUnseenPhone] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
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

  useEffect(() => {
    void refresh().catch((e: Error) => setToast(`API injoignable : ${e.message}`));
    void api.events().then(setEvents).catch(() => undefined);
  }, [refresh]);

  const connected = useStream((e) => {
    if (e.type === 'DEMO_RESET') setEvents([e]);
    else setEvents((l) => [e, ...l].slice(0, 300));
    if (e.type === 'GUARDIAN_NOTIFIED' || e.type === 'NOTIFICATION_ANSWERED' || e.type === 'DEMO_RESET') {
      setPhoneTick((t) => t + 1);
      if (e.type === 'GUARDIAN_NOTIFIED') setUnseenPhone(true);
    }
    if (e.type === 'ACTION_PENDING_APPROVAL' || e.type === 'RULE_PROPOSED') setTab('cases');
    refreshSoon();
  });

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
      onClick={() => {
        setTab(id);
        if (id === 'phones') setUnseenPhone(false);
      }}
      className={`relative flex flex-1 items-center justify-center gap-2 border-b-2 px-2 py-3 text-sm font-semibold transition ${
        tab === id ? 'border-sky-400 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'
      }`}
    >
      {label}
      {badge}
    </button>
  );

  return (
    <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
      {/* ---------- header */}
      <header className="border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur lg:px-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl">🛡</span>
            <span className="text-lg font-bold tracking-wide text-white">MOKENGELI</span>
            <span className="rounded bg-amber-400 px-2 py-0.5 text-[11px] font-bold tracking-widest text-slate-950">SIMULATION</span>
          </div>
          <RedControls state={state} busy={busy} onRun={(v) => act(() => api.run(v))} onReset={() => act(() => api.reset())} />
          <div className="ml-auto flex items-center gap-5">
            <Switch label="Bouclier" on={!!state?.shield} onClick={() => act(() => api.shield(!state?.shield))} />
            <Switch
              label="IA"
              on={!!state?.llmEnabled}
              disabled={!state?.llmAvailable}
              hint={state?.llmAvailable ? undefined : 'Aucune clé LLM : mode déterministe'}
              onClick={() => act(() => api.llm(!state?.llmEnabled))}
            />
            <button onClick={() => setQrOpen(true)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm font-medium text-slate-200 hover:bg-slate-800">
              ▦ QR jury
            </button>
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
            {tabBtn('phones', 'Téléphones', unseenPhone && tab !== 'phones' ? <span className="pulse-dot h-2 w-2 rounded-full bg-emerald-400" /> : null)}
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

            {tab === 'phones' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-1.5">
                  {PHONES.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setPhone(p.id)}
                      className={`rounded-lg px-2 py-1.5 text-xs font-semibold ${phone === p.id ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <PhoneSimulator key={phone} targetId={phone} owner={PHONES.find((p) => p.id === phone)!.owner} refreshKey={phoneTick} />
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

      {/* ---------- QR modal */}
      {qrOpen && state && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setQrOpen(false)}>
          <div className="pop w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-950 p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 flex items-center">
              <h2 className="text-lg font-bold text-white">Scannez pour jouer un rôle</h2>
              <button className="ml-auto text-2xl leading-none text-slate-400 hover:text-white" onClick={() => setQrOpen(false)}>
                ×
              </button>
            </div>
            <p className="mb-4 text-sm text-slate-400">Le téléphone doit être sur le même réseau Wi-Fi que cet ordinateur.</p>
            <QrPanel baseUrl={state.publicWebUrl} size={200} />
          </div>
        </div>
      )}

      {toast && <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-rose-600 px-4 py-2 text-sm text-white shadow-xl">{toast}</div>}
    </div>
  );
}
