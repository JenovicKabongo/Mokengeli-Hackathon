import { useSyncExternalStore } from 'react';

export type Theme = 'dark' | 'light';
const KEY = 'mokengeli-theme';
const listeners = new Set<() => void>();

const current = (): Theme => (document.documentElement.classList.contains('light') ? 'light' : 'dark');

export function setTheme(t: Theme) {
  document.documentElement.classList.toggle('light', t === 'light');
  document.documentElement.style.colorScheme = t;
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    current,
  );
}

/** Small ☀️ / 🌙 switch, used in the dashboard header and on the jury phone page. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const theme = useTheme();
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      onClick={() => setTheme(next)}
      title={next === 'light' ? 'Passer en mode clair' : 'Passer en mode sombre'}
      aria-label={next === 'light' ? 'Passer en mode clair' : 'Passer en mode sombre'}
      className={`flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/60 text-base transition hover:bg-slate-700 ${className}`}
    >
      {theme === 'dark' ? '☀️' : '🌙'}
    </button>
  );
}
