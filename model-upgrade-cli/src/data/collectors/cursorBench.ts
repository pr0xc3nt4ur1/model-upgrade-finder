import type { Collected, RawReading } from './types.ts';
import { USER_AGENT } from './types.ts';

export const CB_PAGE = 'https://cursor.com/cursorbench';

/**
 * Parses leaderboard rows (cells as text). A row needs a model-name cell, a "% solved" cell
 * and a "$ per task" cell; anything else is ignored.
 */
export function parseCursorBenchRows(rows: string[][]): RawReading[] {
  const out: RawReading[] = [];
  for (const cells of rows) {
    const t = cells.map((c) => c.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const pctCell = t.find((c) => /^\d{1,3}(\.\d+)?\s*%$/.test(c));
    const costCell = t.find((c) => /^\$\s*\d+(\.\d+)?$/.test(c));
    const name = t.find((c) => /[a-z]/i.test(c) && c !== pctCell && c !== costCell && !/^#?\d+$/.test(c));
    if (!name || !pctCell || !costCell) continue;
    out.push({ raw: name, score: parseFloat(pctCell), cost: parseFloat(costCell.replace('$', '')) });
  }
  return out;
}

export function parseVersion(text: string): string | undefined {
  return /CursorBench\s*v?(\d+(?:\.\d+)?)/i.exec(text)?.[1];
}

/** Needs the optional `playwright` package and an installed Chromium; plain fetch fails TLS from some machines. */
export async function collectCursorBench(opts: { timeoutMs?: number } = {}): Promise<Collected> {
  const modName = 'playwright';
  let pw: { chromium: { launch: (o: object) => Promise<any> } };
  try {
    pw = await import(modName);
  } catch {
    throw new Error('Playwright not installed. Run: npm i playwright && npx playwright install chromium');
  }
  const browser = await pw.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ userAgent: USER_AGENT });
    await page.goto(CB_PAGE, { waitUntil: 'networkidle', timeout: opts.timeoutMs ?? 30_000 });
    const { rows, text } = await page.evaluate(() => {
      const d = (globalThis as any).document;
      const trs = [...d.querySelectorAll('tr, [role="row"]')] as any[];
      return {
        rows: trs.map((tr) => [...tr.querySelectorAll('td, th, [role="cell"], [role="gridcell"]')].map((c: any) => c.textContent ?? '')),
        text: (d.body?.innerText ?? '') as string,
      };
    });
    const parsed = parseCursorBenchRows(rows);
    return {
      source: 'cb', url: CB_PAGE, fetchedAt: new Date().toISOString(), version: parseVersion(text), rows: parsed,
      notes: parsed.length ? [] : ['CursorBench: no leaderboard rows found (layout may have changed)'],
    };
  } finally {
    await browser.close();
  }
}
