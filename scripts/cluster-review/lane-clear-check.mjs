#!/usr/bin/env node
/**
 * Lane canvas lifecycle check (Chromium, headless, production build): the
 * adaptive-cruise lane view is painted on a canvas; leaving that layout must
 * leave the canvas fully transparent, and coming back must paint it again.
 * For 390×844 and 1024×768, DPR 1 and 2, with and without reduced motion:
 * stuck traffic on the adaptive-cruise layout → layout 1 → back. The canvas
 * pixels are read with getImageData (non-transparent pixel count, max alpha).
 *
 *   npm run build && node scripts/cluster-review/lane-clear-check.mjs [--root <dir with dist/>] [--out <file.json>]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const root = resolve(args.root ?? repo);
const port = Number(args.port ?? 4192);
const { preview } = await import(join(repo, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port, strictPort: true } });
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();

const pixels = () =>
  document.querySelector('.cluster__lane') &&
  (() => {
    const c = document.querySelector('.cluster__lane');
    if (!c.width || !c.height) return { size: `${c.width}x${c.height}`, opaque: 0, maxAlpha: 0 };
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let opaque = 0;
    let maxAlpha = 0;
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] > 0) opaque++;
      if (d[i] > maxAlpha) maxAlpha = d[i];
    }
    return { size: `${c.width}x${c.height}`, opaque, maxAlpha };
  })();

const results = [];
for (const [w, h] of [
  [390, 844],
  [1024, 768],
]) {
  for (const dpr of [1, 2]) {
    for (const reduced of [true, false]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: true, reducedMotion: reduced ? 'reduce' : 'no-preference' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(() => localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: 'lexus-is200t-2016-tw', clusterLayout: 4 })));
      await page.goto(`http://localhost:${port}/#/drive`);
      await page.waitForSelector('.cluster__stage');
      await page.selectOption('select[aria-label="Traffic"]', 'stuck');
      await page.waitForTimeout(1500);
      const shown = await page.evaluate(pixels);
      await page.click('button[aria-label="Cluster layout 1 of 5"]');
      await page.waitForTimeout(1500);
      const left = await page.evaluate(pixels);
      const layout = await page.evaluate(() => document.querySelector('.cluster').dataset.layout);
      await page.click('button[aria-label="Cluster layout 5 of 5"]');
      await page.waitForTimeout(1500);
      const back = await page.evaluate(pixels);
      await ctx.close();
      const ok = shown.opaque > 500 && left.opaque === 0 && layout === '0' && back.opaque > 500 && errors.length === 0;
      results.push({ viewport: `${w}x${h}`, dpr, reduced, shown, left, back, layout, errors, ok });
    }
  }
}
await browser.close();
await server.close();
let failures = 0;
for (const r of results) {
  if (!r.ok) failures++;
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.viewport} DPR ${r.dpr} ${r.reduced ? 'reduced motion' : 'animated     '} · on the ACC layout ${r.shown.opaque} px · after leaving ${r.left.opaque} px (max alpha ${r.left.maxAlpha}, canvas ${r.left.size}) · back ${r.back.opaque} px${r.errors.length ? ' · ERR ' + r.errors.join('; ') : ''}`);
}
const out = resolve(args.out ?? join(here, 'out/lane-clear-check.json'));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ browser: 'Chromium (Playwright, headless)', root, failures, results }, null, 2));
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
