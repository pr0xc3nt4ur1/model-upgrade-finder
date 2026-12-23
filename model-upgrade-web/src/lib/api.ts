import type { Dataset, SourceKey } from './core.ts';

export interface DataResponse {
  dataset: Dataset;
  origin: 'sample' | 'cache' | 'file';
  warning?: string;
  roles: Record<string, string>;
}
export interface SourceOutcome {
  source: SourceKey;
  ok: boolean;
  matched: number;
  error?: string;
}
export interface RefreshResponse extends DataResponse {
  changed: boolean;
  outcomes: SourceOutcome[];
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  return body as T;
}

export const getData = () => call<DataResponse>('/api/data');
export const postRefresh = () => call<RefreshResponse>('/api/refresh', { method: 'POST' });
export const postRole = (role: string, model: string | null) =>
  call<{ roles: Record<string, string> }>('/api/roles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role, model }) });
