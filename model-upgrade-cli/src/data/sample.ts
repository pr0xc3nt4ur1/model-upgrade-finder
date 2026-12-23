import type { Dataset, ModelRow, Vendor } from './types.ts';

type Raw = [string, Vendor, [number, number] | null, [number, number] | null];

// Same numbers as the reviewed web mockup (Main.dc.html, DATA). [score, USD per task].
const RAW: Raw[] = [
  ['Claude Opus 5.6 · low', 'A', [59, 1.44], [59.2, 2.25]],
  ['Claude Opus 5.6 · medium', 'A', [59, 1.62], [58.6, 2.5]],
  ['Claude Opus 5.6 · high', 'A', [61, 2.2], [61.1, 3.2]],
  ['Claude Opus 5.6 · xhigh', 'A', [62, 3.48], [60.9, 4.6]],
  ['Claude Opus 5.6 · max', 'A', [65, 12.5], [63.8, 15.5]],
  ['Claude Sonnet 5.6 · low', 'A', [46, 0.56], [48.7, 0.75]],
  ['Claude Sonnet 5.6 · medium', 'A', [49, 0.74], [51.1, 0.9]],
  ['Claude Sonnet 5.6 · high', 'A', [54, 1.42], [53.8, 1.6]],
  ['Claude Sonnet 5.6 · xhigh', 'A', [57, 2.83], [56.3, 2.5]],
  ['Claude Sonnet 5.6 · max', 'A', [63, 12], [58.9, 6.2]],
  ['Claude Opus 5.5 · low', 'A', [32, 1.16], [40, 1.4]],
  ['Claude Opus 5.5 · medium', 'A', [45, 2.91], [50, 2.85]],
  ['Claude Opus 5.5 · high', 'A', [48, 5], [54.5, 3]],
  ['Claude Opus 5.5 · xhigh', 'A', [54, 7.6], [56.7, 6.4]],
  ['Claude Opus 5.5 · max', 'A', [55, 10], [57.6, 11.8]],
  ['Claude Sonnet 5.5 · low', 'A', [23, 0.63], [34.5, 0.45]],
  ['Claude Sonnet 5.5 · medium', 'A', [28, 0.94], [43.5, 1.4]],
  ['Claude Sonnet 5.5 · high', 'A', [38, 1.98], [50.2, 1.55]],
  ['Claude Sonnet 5.5 · xhigh', 'A', [46, 5.2], null],
  ['Claude Sonnet 5.5 · max', 'A', [52, 6.5], [54.4, 8.7]],
  ['Claude Haiku 5.5 · max', 'A', [34, 2.28], [37, 0.35]],
  ['Claude Fable 5.2 · max', 'A', [62, 33], null],
  ['GPT-6.3 Astra · low', 'O', [41, 0.45], [44, 0.75]],
  ['GPT-6.3 Astra · high', 'O', null, [62, 4.3]],
  ['GPT-6.3 Astra · max', 'O', [61, 7.8], [67.4, 11.2]],
  ['GPT-6.2 Sol · medium', 'O', [48, 0.47], [50.4, 0.8]],
  ['GPT-6.2 Sol · high', 'O', [51, 0.66], [52.1, 1.05]],
  ['GPT-6.2 Sol · xhigh', 'O', [52, 0.78], [53.9, 1.3]],
  ['GPT-6.2 Sol · max', 'O', [54, 1.14], [55.6, 1.65]],
  ['GPT-6.1 Terra · high', 'O', [36, 0.3], null],
  ['GPT-6.1 Terra · xhigh', 'O', [41, 0.42], null],
  ['GPT-6.1 Terra · max', 'O', [47, 1.08], null],
  ['GPT-6 Luna · max', 'O', [24, 0.27], null],
  ['Gemini 4 Neon · xhigh', 'X', [59, 4.6], [63.6, 6.4]],
  ['Gemini Helium · xhigh', 'X', [55, 3.8], null],
  ['MiniMax-M4 · max', 'X', [43, 1.91], null],
  ['Qwen4 Max', 'X', [39, 3.72], null],
  ['DeepSeek V4.1 Flash · max', 'X', [38, 0.97], null],
  ['Muse Ember 1.1 · max', 'X', [37, 0.09], [47, 0.05]],
  ['Grok 4.7 · xhigh', 'X', [34, 17], [46, 6.9]],
];

const rd = (r: [number, number] | null) => (r ? { score: r[0], cost: r[1] } : null);

export const SAMPLE_MODELS: ModelRow[] = RAW.map(([name, vendor, aa, cb]) => ({ name, vendor, aa: rd(aa), cb: rd(cb) }));

export const SAMPLE_DATASET: Dataset = {
  schema: 1,
  fetchedAt: '2026-12-23T06:00:00Z',
  sample: true,
  sources: {
    aa: { label: 'Artificial Analysis', url: 'https://artificialanalysis.ai/models', fetchedAt: '2026-12-23T06:00:00Z' },
    cb: { label: 'CursorBench', url: 'https://cursor.com/cursorbench', fetchedAt: '2026-12-23T06:00:00Z', version: '4.1' },
  },
  models: SAMPLE_MODELS,
};
