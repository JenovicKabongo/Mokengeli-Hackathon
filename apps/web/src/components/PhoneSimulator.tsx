import { useEffect, useRef, useState } from 'react';
import type { NotificationDto } from '@mokengeli/shared';
import { api } from '../api';

const TONE: Record<string, string> = {
  green: 'bg-emerald-600 hover:bg-emerald-500 text-white',
  red: 'bg-rose-600 hover:bg-rose-500 text-white',
  neutral: 'bg-slate-500 hover:bg-slate-600 text-white',
};
/** Users are only reached by SMS or e-mail. */
const CHANNEL: Record<string, { icon: string; label: string; accent: string }> = {
  SMS: { icon: '💬', label: 'SMS · RAWBANK', accent: 'border-l-sky-400' },
  EMAIL: { icon: '✉️', label: 'E-mail · Rawbank Sécurité', accent: 'border-l-violet-400' },
};

/**
 * Notifications of one target (agent code or customer id). `refreshKey` changes on Guardian events.
 * framed = phone mock-up in the dashboard; otherwise full-screen page for the jury's phone.
 */
export default function PhoneSimulator({
  targetId,
  owner,
  refreshKey,
  framed = true,
}: {
  targetId: string;
  owner: string;
  refreshKey: number;
  framed?: boolean;
}) {
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const known = useRef<Set<string> | null>(null);
  const large = !framed;

  useEffect(() => {
    let alive = true;
    api
      .notifications(targetId)
      .then((list) => {
        if (!alive) return;
        if (known.current && large && list.some((n) => !known.current!.has(n.id))) navigator.vibrate?.([200, 100, 200]);
        known.current = new Set(list.map((n) => n.id));
        setItems(list);
        setError(null);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [targetId, refreshKey, large]);

  const answer = async (n: NotificationDto, value: string) => {
    try {
      const updated = await api.answer(n.id, value);
      setItems((l) => l.map((x) => (x.id === n.id ? updated : x)));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const list = (
    <div className={`scroll-thin flex-1 space-y-2.5 overflow-y-auto ${large ? 'p-4' : 'p-3'}`}>
      {error && <div className="rounded-lg bg-rose-900/60 p-2 text-sm text-rose-100">{error}</div>}
      {items.length === 0 && (
        <div className="flex h-full flex-col items-center justify-center gap-1 text-center text-slate-500">
          <div className={large ? 'text-5xl' : 'text-3xl'}>🔕</div>
          <div className={large ? 'text-lg' : 'text-sm'}>Aucune notification</div>
        </div>
      )}
      {items.map((n) => {
        const actionable = n.choices.length > 0 && !n.answer;
        const ch = CHANNEL[n.channel] ?? CHANNEL.SMS;
        return (
          <div key={n.id} className={`pop rounded-2xl border-l-4 ${ch.accent} ${actionable ? 'bg-slate-800 ring-1 ring-rose-500/60' : 'bg-slate-800/70'} ${large ? 'p-4' : 'p-3'}`}>
            <div className={`flex items-center gap-1 ${large ? 'text-sm' : 'text-[11px]'} text-slate-400`}>
              <span>{ch.icon}</span>
              <span className="truncate font-medium">{ch.label}</span>
              <span className="ml-auto shrink-0">{new Date(n.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div className={`${large ? 'text-xl' : 'text-sm'} mt-1 font-semibold text-slate-50`}>
              {n.channel === 'EMAIL' && <span className="font-normal text-slate-400">Objet : </span>}
              {n.title}
            </div>
            <div className={`${large ? 'text-lg' : 'text-[13px]'} mt-1 leading-snug text-slate-200`}>{n.body}</div>
            {n.answer ? (
              <div className={`mt-2 rounded-lg bg-slate-900/60 px-3 py-1.5 ${large ? 'text-base' : 'text-xs'} text-slate-300`}>
                ✔ Réponse : <b>{n.choices.find((c) => c.value === n.answer)?.label}</b>
              </div>
            ) : (
              n.choices.length > 0 && (
                <div className={`mt-3 grid ${large ? 'gap-2.5' : 'gap-1.5'}`}>
                  {n.choices.map((c) => (
                    <button
                      key={c.value}
                      onClick={() => answer(n, c.value)}
                      className={`rounded-xl font-semibold transition active:scale-[.98] ${large ? 'px-4 py-4 text-lg' : 'px-3 py-2 text-[13px]'} ${TONE[c.tone]}`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              )
            )}
          </div>
        );
      })}
    </div>
  );

  if (!framed) return <div className="flex h-full flex-col">{list}</div>;
  return (
    <div className="mx-auto flex h-[min(540px,calc(100vh-250px))] min-h-[420px] w-full max-w-[300px] flex-col overflow-hidden rounded-[2.2rem] border-[5px] border-slate-700 bg-slate-950 shadow-xl">
      <div className="relative flex items-center justify-between px-6 pb-1 pt-2 text-[10px] text-slate-400">
        <span>{new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
        <span className="absolute left-1/2 top-0 h-5 w-24 -translate-x-1/2 rounded-b-xl bg-slate-700" />
        <span>📶 🔋</span>
      </div>
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2">
        <span className="truncate text-sm font-semibold text-slate-50">{owner}</span>
      </div>
      {list}
    </div>
  );
}
