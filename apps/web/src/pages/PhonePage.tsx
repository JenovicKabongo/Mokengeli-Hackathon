import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PhoneSimulator from '../components/PhoneSimulator';
import { useStream } from '../hooks/useStream';
import { ThemeToggle } from '../theme';
import { PHONES, phonePath } from '../phones';

/** One page per phone (opened from the dashboard menu). Live through SSE. */
export default function PhonePage() {
  const { kind, id = '' } = useParams();
  const [tick, setTick] = useState(0);
  const connected = useStream((e) => {
    if (e.type === 'GUARDIAN_NOTIFIED' || e.type === 'DEMO_RESET') setTick((t) => t + 1);
  });
  const phone = PHONES.find((p) => p.id === id);
  const owner = phone?.name ?? id;
  useEffect(() => {
    document.title = `${owner} · MOKENGELI`;
  }, [owner]);

  return (
    <div className="flex h-[100dvh] justify-center bg-slate-950">
      <div className="flex h-full w-full max-w-xl flex-col sm:border-x sm:border-slate-800">
        <header className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
          <span className="text-2xl">{phone?.icon ?? (kind === 'agent' ? '🏪' : '👤')}</span>
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-50">{owner}</div>
            <div className="text-xs text-slate-400">
              {phone ? `${phone.role} · notifié par ${phone.channel}` : kind === 'agent' ? 'Agent de terrain' : 'Client illicocash'}
            </div>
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
          <PhoneSimulator targetId={id} refreshKey={tick} />
        </div>
        <nav className="flex gap-1.5 overflow-x-auto border-t border-slate-800 px-3 py-2">
          {PHONES.map((p) => (
            <Link
              key={p.id}
              to={phonePath(p)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${p.id === id ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
            >
              {p.icon} {p.name.split(' · ')[0]}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
