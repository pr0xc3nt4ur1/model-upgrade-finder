import type { Vendor } from '../data/types.ts';

export interface Theme {
  name: 'dark' | 'light';
  fg: string; muted: string; faint: string; border: string;
  vendor: Record<Vendor, string>;
  accent: string;      // accent text / borders (readable on the background)
  accentBg: string;    // solid accent fill, used with accentOn text
  accentOn: string;
  good: string; bad: string;
  row1: string; row23: string; rowBase: string; // row tints
  selBg: string; selFg: string;                 // inverse selection
  selRow: string;                               // selected table row
}

// Artificial Analysis style: Anthropic terracotta, OpenAI ink (white on dark), others grey, accent blue.
export const DARK: Theme = {
  name: 'dark',
  fg: '#e6e8eb', muted: '#a3a9b4', faint: '#6b7280', border: '#3d4350',
  vendor: { A: '#cc785c', O: '#f2f3f5', X: '#9aa0aa' },
  accent: '#7d9bff', accentBg: '#2350d8', accentOn: '#ffffff',
  good: '#56c776', bad: '#f47067',
  row1: '#1d2b5c', row23: '#151e3d', rowBase: '#3b241a',
  selBg: '#e6e8eb', selFg: '#111318', selRow: '#34405e',
};

export const LIGHT: Theme = {
  name: 'light',
  fg: '#16181d', muted: '#4d5361', faint: '#8a8f98', border: '#c4c9d2',
  vendor: { A: '#b0583a', O: '#16181d', X: '#7b818b' },
  accent: '#2350d8', accentBg: '#2350d8', accentOn: '#ffffff',
  good: '#17663a', bad: '#b3261e',
  row1: '#dfe7fd', row23: '#eef2fe', rowBase: '#fbefe7',
  selBg: '#16181d', selFg: '#ffffff', selRow: '#c9d6fb',
};

/** --theme / MODEL_UPGRADE_THEME, else COLORFGBG (bg 7 or 15 = light), else dark. */
export function detectTheme(explicit?: string): Theme {
  const t = explicit ?? process.env.MODEL_UPGRADE_THEME;
  if (t === 'light') return LIGHT;
  if (t === 'dark') return DARK;
  const bg = process.env.COLORFGBG?.split(';').at(-1);
  return bg === '7' || bg === '15' ? LIGHT : DARK;
}
