import { useState } from 'react';
import type { Actor, StreamEvent } from '@mokengeli/shared';

const ACTOR: Record<Actor, { dot: string; text: string; name: string }> = {
  RED: { dot: 'bg-rose-500', text: 'text-rose-300', name: 'Rouge' },
  BLUE: { dot: 'bg-sky-500', text: 'text-sky-300', name: 'Bleu' },
  GUARDIAN: { dot: 'bg-emerald-500', text: 'text-emerald-300', name: 'Gardien' },
  SYSTEM: { dot: 'bg-slate-500', text: 'text-slate-400', name: 'Système' },
  HUMAN: { dot: 'bg-violet-500', text: 'text-violet-300', name: 'Humain' },
};
const FILTERS: { id: Actor | 'ALL'; label: string }[] = [
  { id: 'ALL', label: 'Tout' },
  { id: 'RED', label: 'Rouge' },
  { id: 'BLUE', label: 'Bleu' },
  { id: 'GUARDIAN', label: 'Gardien' },
  { id: 'HUMAN', label: 'Humain' },
];

export default function Timeline({ events }: { events: StreamEvent[] }) {
  const [filter, setFilter] = useState<Actor | 'ALL'>('ALL');
  const [showTools, setShowTools] = useState(false);
  const list = events.filter((e) => (showTools || e.type !== 'BLUE_TOOL_CALL') && (filter === 'ALL' || e.actor === filter)).slice(0, 120);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 pb-3">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${filter === f.id ? 'bg-slate-200 text-slate-900' : 'bg-slate-800 text-slate-400 hover:text-slate-200'}`}
          >
            {f.label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-500">
          <input type="checkbox" checked={showTools} onChange={(e) => setShowTools(e.target.checked)} className="accent-sky-500" /> outils du Bleu
        </label>
      </div>
      <ol className="scroll-thin min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
        {list.map((e) => {
          const a = ACTOR[e.actor] ?? ACTOR.SYSTEM;
          return (
            <li key={e.id} className="flex gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-slate-800/50">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.dot}`} />
              <div className="min-w-0">
                <div className="text-slate-200">{e.summary}</div>
                <div className="text-xs text-slate-500">
                  <span className={a.text}>{a.name}</span> · {new Date(e.createdAt).toLocaleTimeString('fr-FR')}
                </div>
              </div>
            </li>
          );
        })}
        {list.length === 0 && <li className="py-6 text-center text-sm text-slate-500">Aucun événement.</li>}
      </ol>
    </div>
  );
}
