import { useState } from 'react';
import { useParams } from 'react-router-dom';
import PhoneSimulator from '../components/PhoneSimulator';
import { useStream } from '../hooks/useStream';
import { ThemeToggle } from '../theme';

const NAMES: Record<string, string> = {
  'AG-007': 'Agent Masina · AG-007',
  'cust-jonathan': 'Jonathan B.',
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
          <div className="truncate font-semibold text-slate-50">{owner}</div>
          <div className="text-xs text-slate-400">{kind === 'agent' ? 'Agent de terrain' : 'Client illicocash'} · SMS & e-mail</div>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="flex items-center gap-1 text-[11px] text-slate-400">
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400' : 'pulse-dot bg-rose-500'}`} />
            {connected ? 'en direct' : 'reconnexion…'}
          </span>
          <ThemeToggle />
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <PhoneSimulator targetId={id} owner={owner} refreshKey={tick} framed={false} />
      </div>
    </div>
  );
}
