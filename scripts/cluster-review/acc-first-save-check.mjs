#!/usr/bin/env node
/**
 * ACC page, fresh profile (Codex P2 acc_first_custom_save_discards_draft): type a custom gap (0.25 s, 0 s,
 * 63 m) and activate "Use custom gap" by mouse click, touch tap and keyboard (Tab to the button, Enter). The
 * saved gap must be the typed one, and Live Drive must show it as the active custom gap, also after a reload.
 *
 *   npm run build && node scripts/cluster-review/acc-first-save-check.mjs [--root <dir with dist/>] [--port <n>]
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const root = resolve(args.root ?? resolve(here, '../..'));
const { preview } = await import(join(resolve(here, '../..'), 'node_modules/vite/dist/node/index.js'));
const port = Number(args.port ?? 4199);
const server = await preview({ root, logLevel: 'error', preview: { port, strictPort: true } });
const BASE = `http://localhost:${port}/`;
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();

const CASES = [
  ['time', '0.25', { mode: 'time', timeS: 0.25 }, '0.25 s'],
  ['time', '0', { mode: 'time', timeS: 0 }, '0.0 s'],
  ['distance', '63', { mode: 'distance', distanceM: 63 }, '63 m'],
];
const failures = [];
for (const how of ['mouse', 'touch', 'keyboard']) {
  for (const [mode, typed, want, label] of CASES) {
    const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: how === 'touch' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${BASE}#/acc`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    const field = page.locator('.acc__input');
    await field.waitFor();
    if (mode === 'distance') await page.getByRole('radio', { name: 'Distance (m)' }).click();
    if (how === 'touch') await field.tap();
    else await field.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type(typed);
    const use = page.getByRole('button', { name: 'Use custom gap' });
    if (how === 'mouse') await use.click();
    else if (how === 'touch') await use.tap();
    else {
      for (let i = 0; i < 12 && (await page.evaluate(() => document.activeElement?.textContent?.trim())) !== 'Use custom gap'; i++) await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
    }
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cps:v1:settings') ?? '{}').accGap ?? null);
    const savedOk = saved?.choice === 'custom' && Object.entries(want).every(([k, v]) => saved.custom?.[k] === v);
    const chip = async () => {
      const b = page.locator('.drive__lower').getByRole('button', { name: `Following gap: custom, ${label}` });
      return (await b.count()) > 0 ? await b.first().getAttribute('aria-pressed') : 'missing';
    };
    await page.goto(`${BASE}#/drive`);
    await page.waitForSelector('.drive__lower');
    const drive = await chip();
    await page.reload();
    await page.waitForSelector('.drive__lower');
    const reload = await chip();
    const ok = savedOk && drive === 'true' && reload === 'true' && errors.length === 0;
    const line = `${how.padEnd(8)} ${mode.padEnd(8)} typed ${typed.padEnd(4)} saved ${JSON.stringify(saved?.custom ?? null)} (${saved?.choice ?? '-'}) · Drive ${drive} · reload ${reload} · errors ${errors.length}`;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`);
    if (!ok) failures.push(line);
    await context.close();
  }
}
console.log(failures.length ? `${failures.length} failed` : 'all passed');
await browser.close();
await server.close();
process.exit(failures.length ? 1 : 0);
