import { useEffect, useRef, useState } from 'react';
import type { StreamEvent } from '@mokengeli/shared';
import { API_URL } from '../api';

/** SSE subscription to /stream with automatic reconnection. */
export function useStream(onEvent: (e: StreamEvent) => void): boolean {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const connect = () => {
      es = new EventSource(`${API_URL}/stream`);
      es.onopen = () => setConnected(true);
      es.onmessage = (m) => {
        try {
          cb.current(JSON.parse(m.data) as StreamEvent);
        } catch {
          /* ignore malformed */
        }
      };
      es.onerror = () => {
        setConnected(false);
        es?.close();
        if (!closed) retry = setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      es?.close();
    };
  }, []);
  return connected;
}

/** Debounced callback (used to refresh data at most every N ms while events flow). */
export function useDebounced(fn: () => void, ms: number) {
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  const f = useRef(fn);
  f.current = fn;
  return () => {
    clearTimeout(t.current);
    t.current = setTimeout(() => f.current(), ms);
  };
}
