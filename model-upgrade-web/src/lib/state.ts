import type { Cap, ChartKey, RankBy, Scope } from './core.ts';

export interface UiState {
  base: string;
  cap: Cap;
  minGain: number;
  rankBy: RankBy;
  scope: Scope;
  /** 0..100: capability vs savings (w). */
  w: number;
  /** 0..100: Artificial Analysis vs CursorBench (ws). */
  ws: number;
  chart: ChartKey;
  showAll: boolean;
}

export const DEFAULT_UI: UiState = {
  base: 'Claude Opus 5.5 · low', cap: 10, minGain: 0, rankBy: 'both', scope: 'AO', w: 70, ws: 50, chart: 'blend', showAll: false,
};

const KEY = 'model-upgrade-web:v1';

/** Tiny store: settings remembered in this browser; listeners run on every change. */
export function createStore() {
  let s: UiState = DEFAULT_UI;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object') s = { ...DEFAULT_UI, ...raw, chart: DEFAULT_UI.chart }; // every visit starts on the blend
  } catch {
    /* ignore */
  }
  const listeners: ((s: UiState, prev: UiState) => void)[] = [];
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* private mode */
    }
  };
  return {
    get: () => s,
    set(patch: Partial<UiState>) {
      const prev = s;
      s = { ...s, ...patch };
      save();
      for (const f of listeners) f(s, prev);
    },
    reset() {
      const prev = s;
      s = DEFAULT_UI;
      save();
      for (const f of listeners) f(s, prev);
    },
    on(f: (s: UiState, prev: UiState) => void) {
      listeners.push(f);
    },
  };
}
export type Store = ReturnType<typeof createStore>;
