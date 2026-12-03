#!/usr/bin/env node
/**
 * Matched adaptive-cruise captures for a before/after comparison (Chromium,
 * headless). The page runs on Playwright's virtual clock (Date, timers,
 * performance.now and requestAnimationFrame), advanced in fixed 1/60 s
 * steps, so two builds given the same car, traffic seed and inputs reach the
 * same simulation state at the same virtual time. At each capture time the
 * cluster (adaptive-cruise layout) and the road strip are saved, with the
 * simulation's own numbers (lead id and gap, cars near the player) next to them.
 *
 *   npm run build && node scripts/cluster-review/acc-captures.mjs --root <dir with dist/> --out <dir>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const root = resolve(args.root ?? repo);
const out = resolve(args.out ?? join(here, 'out/acc-captures'));
mkdirSync(out, { recursive: true });
const port = Number(args.port ?? 4193);
const { preview } = await import(join(repo, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port, strictPort: true } });
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const CAD = '2022-cadillac-ct5-v-blackwing-10at-us-sedan-rwd-10at';

const SCENARIOS = [
  { name: 'stop-and-go', traffic: 'stuck', gap: { choice: 'preset-1' }, at: [8, 16, 24] },
  { name: 'mid-traffic', traffic: 'mid', gap: { choice: 'preset-1' }, at: [6, 11, 20] },
  { name: 'target-250m', traffic: 'mid', gap: { choice: 'custom', custom: { mode: 'distance', timeS: 2, distanceM: 250 } }, at: [12] },
];

const meta = [];
for (const sc of SCENARIOS) {
  const ctx = await browser.newContext({ viewport: { width: 1133, height: 744 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2026-12-01T05:00:00Z') });
  // Paused: time moves only in the fixed steps below, whatever the machine's speed.
  await page.clock.pauseAt(new Date('2026-12-01T05:00:01Z'));
  await page.addInitScript((g) => localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: g.car, clusterLayout: 4, accGap: g.gap })), { car: CAD, gap: sc.gap });
  await page.goto(`http://localhost:${port}/#/drive`);
  await page.waitForSelector('.cluster__stage');
  await page.clock.runFor(500);
  await page.selectOption('select[aria-label="Traffic"]', sc.traffic);
  await page.keyboard.press('a');
  let t = 0;
  for (const at of sc.at) {
    while (t < at * 1000) {
      await page.clock.runFor(1000 / 60);
      t += 1000 / 60;
    }
    const file = `${sc.name}-${at}s.png`;
    const cb = await page.locator('.cluster__stage').boundingBox();
    const rb = await page.locator('.road').boundingBox();
    await page.screenshot({ path: join(out, file), clip: { x: rb.x, y: cb.y, width: rb.width, height: rb.y + rb.height - cb.y } });
    const sim = await page.evaluate(() => {
      const road = document.querySelector('.road__canvas').roadScene;
      return {
        speed: document.querySelector('.cluster__speed')?.textContent,
        lead: document.querySelector('.cluster__lead')?.textContent,
        target: document.querySelector('.cluster__target-text')?.textContent,
        near: road.bodies.filter((b) => b.car.dx - b.car.lengthM < 15 && b.car.dx > -5).map((b) => ({ id: b.car.id, lane: +b.car.lat.toFixed(2), rearM: +(b.car.dx - b.car.lengthM).toFixed(1), lead: b.car.isLead })),
      };
    });
    meta.push({ file, ...sim });
  }
  await ctx.close();
}
writeFileSync(join(out, 'captures.json'), JSON.stringify({ root, meta }, null, 1));
console.log(JSON.stringify(meta.map((m) => `${m.file}: ${m.speed} km/h · ${m.lead} · near ${JSON.stringify(m.near)}`), null, 1));
await browser.close();
await server.close();
