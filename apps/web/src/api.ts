import type { AlertDto, DemoStateDto, GraphDto, MetricsDto, NotificationDto, RuleDto, StreamEvent } from '@mokengeli/shared';

/** API base: VITE_API_URL, or the same host as the page on port 3000 (works from jury phones on the LAN). */
export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) || `${window.location.protocol}//${window.location.hostname}:3000`;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { message?: string }).message ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}
const post = <T>(path: string, body?: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

export type AlertWithNotes = AlertDto & { notes: string[] };

export const api = {
  state: () => call<DemoStateDto>('/demo/state'),
  reset: () => post('/demo/reset'),
  shield: (enabled: boolean) => post<DemoStateDto>('/demo/shield', { enabled }),
  llm: (enabled: boolean) => post<DemoStateDto>('/demo/llm', { enabled }),
  run: (variant: 'BASE' | 'EVASION') => post<{ runId: string }>('/red/run', { variant }),
  metrics: () => call<MetricsDto>('/metrics'),
  graph: () => call<GraphDto>('/graph'),
  alerts: () => call<AlertWithNotes[]>('/alerts'),
  rules: () => call<RuleDto[]>('/rules'),
  events: () => call<StreamEvent[]>('/events?limit=150'),
  approve: (id: string) => post(`/actions/${id}/approve`),
  reject: (id: string) => post(`/actions/${id}/reject`),
  notifications: (targetId: string) => call<NotificationDto[]>(`/guardian/notifications?targetId=${encodeURIComponent(targetId)}`),
  answer: (id: string, answer: string) => post<NotificationDto>(`/guardian/notifications/${id}/answer`, { answer }),
};
