import { useEffect, useRef, useState } from 'react';
import type { NotificationDto } from '@mokengeli/shared';
import { api } from '../api';

/** Users are only reached by SMS or e-mail, from a no-reply sender: messages are informational only. */
const CHANNEL: Record<string, { icon: string; label: string; accent: string }> = {
  SMS: { icon: '💬', label: 'SMS · RAWBANK', accent: 'border-l-sky-400' },
  EMAIL: { icon: '✉️', label: 'E-mail · no-reply Rawbank Sécurité', accent: 'border-l-violet-400' },
};

/** Notifications of one target (agent code or customer id), shown full page. `refreshKey` changes on Guardian events. */
export default function PhoneSimulator({ targetId, refreshKey }: { targetId: string; refreshKey: number }) {
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const known = useRef<Set<string> | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .notifications(targetId)
      .then((list) => {
        if (!alive) return;
        if (known.current && list.some((n) => !known.current!.has(n.id))) navigator.vibrate?.([200, 100, 200]);
        known.current = new Set(list.map((n) => n.id));
        setItems(list);
        setError(null);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [targetId, refreshKey]);

  return (
    <div className="scroll-thin h-full space-y-2.5 overflow-y-auto p-4">
      {error && <div className="rounded-lg bg-rose-900/60 p-2 text-sm text-rose-100">{error}</div>}
      {items.length === 0 && (
        <div className="flex h-full flex-col items-center justify-center gap-1 text-center text-slate-500">
          <div className="text-5xl">🔕</div>
          <div className="text-lg">Aucune notification</div>
        </div>
      )}
      {items.map((n) => {
        const ch = CHANNEL[n.channel] ?? CHANNEL.SMS;
        return (
          <div key={n.id} className={`pop rounded-2xl border-l-4 bg-slate-800 p-4 ${ch.accent}`}>
            <div className="flex items-center gap-1 text-sm text-slate-400">
              <span>{ch.icon}</span>
              <span className="truncate font-medium">{ch.label}</span>
              <span className="ml-auto shrink-0">{new Date(n.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div className="mt-1 text-xl font-semibold text-slate-50">
              {n.channel === 'EMAIL' && <span className="font-normal text-slate-400">Objet : </span>}
              {n.title}
            </div>
            <div className="mt-1 text-lg leading-snug text-slate-200">{n.body}</div>
            <div className="mt-3 border-t border-slate-700 pt-2 text-xs italic text-slate-500">
              Message automatique à titre informatif. Merci de ne pas y répondre.
            </div>
          </div>
        );
      })}
    </div>
  );
}
