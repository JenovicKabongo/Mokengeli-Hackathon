import { useState } from 'react';
import { useParams } from 'react-router-dom';
import PhoneSimulator from '../components/PhoneSimulator';
import { useStream } from '../hooks/useStream';

const NAMES: Record<string, string> = {
  'AG-007': 'Agent Masina · AG-007',
  'cust-jonathan': 'Jonathan B.',
  'cust-sarah': 'Sarah L.',
  'victim-papy': 'Papy M.',
};

/** Full-screen phone opened by a jury member (QR code). Live through SSE. */
export default function PhonePage() {
  const { kind, id = '' } = useParams();
  const [tick, setTick] = useState(0);
  const connected = useStream((e) => {
    if (e.type === 'GUARDIAN_NOTIFIED' || e.type === 'NOTIFICATION_ANSWERED' || e.type === 'DEMO_RESET') setTick((t) => t + 1);
  });
  const owner = NAMES[id] ?? id;
  return (
    <div className="flex h-[100dvh] flex-col bg-slate-950">
      <header className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
        <span className="text-2xl">{kind === 'agent' ? '🏪' : '👤'}</span>
        <div className="min-w-0">
          <div className="truncate font-semibold text-white">{owner}</div>
          <div className="text-xs text-slate-400">{kind === 'agent' ? 'Terminal agent de terrain' : 'Application illicocash'} · MOKENGELI</div>
        </div>
        <div className="ml-auto flex flex-col items-end gap-1">
          <span className="rounded bg-amber-400 px-1.5 text-[10px] font-bold text-slate-950">SIMULATION</span>
          <span className="flex items-center gap-1 text-[11px] text-slate-400">
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400' : 'pulse-dot bg-rose-500'}`} />
            {connected ? 'en direct' : 'reconnexion…'}
          </span>
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <PhoneSimulator targetId={id} owner={owner} refreshKey={tick} framed={false} />
      </div>
    </div>
  );
}
