import { useEffect, useRef, useState } from 'react';
import type { MetricsDto } from '@mokengeli/shared';

function useAnimatedNumber(target: number, ms = 900) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      setV(a + (target - a) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return Math.round(v);
}

const usd = (n: number) => `${n.toLocaleString('fr-FR')} $`;

function Kpi({ label, value, accent, big, className = '' }: { label: string; value: string; accent: string; big?: boolean; className?: string }) {
  return (
    <div className={`min-w-0 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-2.5 ${className}`}>
      <div className="truncate text-xs font-medium uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`whitespace-nowrap font-bold tabular-nums ${big ? 'text-2xl xl:text-3xl' : 'text-xl xl:text-2xl'} ${accent}`}>{value}</div>
    </div>
  );
}

/** Key figures of the demo. */
export default function KpiBar({ metrics }: { metrics: MetricsDto | null }) {
  const saved = useAnimatedNumber(metrics?.savedAmount ?? 0);
  const lost = useAnimatedNumber(metrics?.lostAmount ?? 0);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      <Kpi label="Sauvé" value={usd(saved)} accent="text-emerald-400" big />
      <Kpi label="Perdu" value={usd(lost)} accent="text-rose-400" big />
      <Kpi label="Détection" value={metrics?.avgDetectionMs != null ? `${metrics.avgDetectionMs} ms` : '—'} accent="text-slate-100" />
      <Kpi label="Comptes gelés" value={String(metrics?.frozenAccounts ?? 0)} accent="text-sky-300" />
      <Kpi label="Manipulations IA" value={String(metrics?.manipulationAttempts ?? 0)} accent="text-amber-300" className="col-span-2 sm:col-span-1" />
    </div>
  );
}
