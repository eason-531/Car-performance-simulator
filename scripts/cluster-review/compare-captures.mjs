#!/usr/bin/env node
/**
 * Matched captures for a before/after comparison (Chromium, headless): the
 * same car, viewport and input on a given build — accelerate to the target
 * speed, hold it with conventional cruise (steady input), then capture every
 * cluster layout. Run once per build into its own directory and compare the
 * files of the same name.
 *
 *   npm run build && node scripts/cluster-review/compare-captures.mjs --root <dir with dist/> --out <dir>
 *     [--car <id>] [--kmh 83] [--width 1133 --height 744] [--scale 2]
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const root = resolve(args.root ?? repo);
const out = resolve(args.out ?? join(here, 'out/captures'));
mkdirSync(out, { recursive: true });
const car = args.car ?? '2022-cadillac-ct5-v-blackwing-10at-us-sedan-rwd-10at';
const kmh = Number(args.kmh ?? 83);
const port = Number(args.port ?? 4194);
const { preview } = await import(join(repo, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port, strictPort: true } });
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: Number(args.width ?? 1133), height: Number(args.height ?? 744) }, deviceScaleFactor: Number(args.scale ?? 2), hasTouch: true });
const page = await ctx.newPage();
await page.addInitScript((c) => localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: c, clusterLayout: 0 })), car);
await page.goto(`http://localhost:${port}/#/drive`);
await page.waitForSelector('.cluster__stage, .drive__cluster');
const speed = () => page.evaluate(() => Number(document.querySelector('[role="meter"][aria-label="Speed"], .gauge[aria-label="Speed"]')?.getAttribute('aria-valuenow') ?? 0));
await page.keyboard.down('w');
const t0 = Date.now();
while ((await speed()) < kmh - 1 && Date.now() - t0 < 20000) await page.waitForTimeout(20);
await page.keyboard.up('w');
await page.click('button:text-is("SET")');
await page.waitForTimeout(2500);
const shots = [];
const cluster = (await page.$('.cluster')) ? '.cluster__stage' : '.drive__cluster';
if (cluster === '.cluster__stage') {
  for (let i = 0; i < 5; i++) {
    await page.click(`button[aria-label="Cluster layout ${i + 1} of 5"]`);
    await page.waitForTimeout(900);
    const file = join(out, `layout-${i}.png`);
    await page.locator(cluster).screenshot({ path: file });
    shots.push(file);
  }
  // Close-ups: the tach needle on the large central dial and the bar marker of the digital layout.
  const box = async () => page.locator(cluster).boundingBox();
  await page.click('button[aria-label="Cluster layout 3 of 5"]');
  await page.waitForTimeout(900);
  let b = await box();
  const needle = await page.evaluate(() => {
    const n = [...document.querySelectorAll('.cluster__needle')].find((l) => Number(l.getAttribute('stroke-width')) >= 6);
    const r = n.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  await page.screenshot({ path: join(out, 'zoom-tach-needle.png'), clip: { x: Math.max(b.x, needle.x - 50), y: Math.max(b.y, needle.y - 40), width: needle.w + 100, height: needle.h + 80 } });
  await page.click('button[aria-label="Cluster layout 4 of 5"]');
  await page.waitForTimeout(900);
  b = await box();
  const marker = await page.evaluate(() => {
    const ns = [...document.querySelectorAll('.cluster__needle')];
    const r = ns.map((n) => n.getBoundingClientRect()).sort((p, q) => p.y - q.y)[0];
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  await page.screenshot({ path: join(out, 'zoom-bar-marker.png'), clip: { x: marker.x - 120, y: Math.max(b.y, marker.y - 30), width: 240, height: marker.h + 70 } });
} else {
  const file = join(out, 'single-dashboard.png');
  await page.locator(cluster).screenshot({ path: file });
  shots.push(file);
}
console.log(JSON.stringify({ root, car, kmh: await speed(), shots }));
await browser.close();
await server.close();
