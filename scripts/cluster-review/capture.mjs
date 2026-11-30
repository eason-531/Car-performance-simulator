#!/usr/bin/env node
/**
 * Short captures of the cluster transitions and the ACC gap choice (production build, Chromium headless,
 * 1024×768, recorded with Playwright's video at the page's own frame rate, converted to GIF with ffmpeg):
 *   cluster-transitions.gif · the cluster and road while driving: swipes through all five layouts, the gap
 *                             buttons on the adaptive cruise layout, a held mid-swipe released back;
 *   acc-page.gif            · the ACC page: a custom fixed distance entered and used, back to Live Drive.
 * A dot shows where the pointer is during swipes and taps (headless video has no cursor).
 *
 *   npm run build && node scripts/cluster-review/capture.mjs [--dir docs/cluster-review]
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const outDir = resolve(args.dir ?? join(root, 'docs/cluster-review'));
const tmp = join(here, 'out/video');
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
mkdirSync(outDir, { recursive: true });

const { preview } = await import(join(root, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port: 4196, strictPort: true } });
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, recordVideo: { dir: tmp, size: { width: 1024, height: 768 } } });
const page = await ctx.newPage();
const t0 = Date.now();
await page.addInitScript(() => {
  localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: 'lexus-is200t-2016-tw', clusterLayout: 0 }));
  addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div');
    dot.style.cssText = 'position:fixed;z-index:99999;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(255,255,255,.28);border:2px solid rgba(255,255,255,.85);pointer-events:none;opacity:0;transition:opacity 120ms';
    document.body.appendChild(dot);
    addEventListener('pointermove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
    addEventListener('pointerdown', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; dot.style.opacity = '1'; }, true);
    addEventListener('pointerup', () => { dot.style.opacity = '0'; }, true);
  });
});
await page.goto('http://localhost:4196/#/drive');
await page.waitForSelector('.cluster__stage');
await page.selectOption('select[aria-label="Traffic"]', 'cut-in');
await page.keyboard.press('a');
await page.waitForTimeout(3000);
const box = await page.locator('.cluster__stage').boundingBox();
const swipe = async (dir, hold = 0) => {
  const y = box.y + box.height * 0.5;
  const x0 = box.x + box.width * (dir < 0 ? 0.72 : 0.28);
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let k = 1; k <= 14; k++) {
    await page.mouse.move(x0 + dir * box.width * 0.3 * (k / 14), y);
    await page.waitForTimeout(18);
  }
  if (hold) await page.waitForTimeout(hold);
  await page.mouse.up();
  await page.waitForTimeout(1300);
};
// Through all five layouts while driving, then one held mid-swipe and released back, then back to the start.
for (let i = 0; i < 4; i++) await swipe(-1);
await page.waitForTimeout(600);
// ACC layout: the gap buttons; the target moves, the measured lead distance follows.
const gap = (name) => page.locator('.cluster__gapsel').getByRole('button', { name });
for (const name of ['Following gap: 1 bar, 1.0 s', 'Following gap: 4 bars, 2.5 s']) {
  const b = await gap(name).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(3500);
}
await page.locator('.cluster__gapsel').getByRole('button', { name: /Following gap: Default/ }).click();
await page.waitForTimeout(1500);
await swipe(-1); // wraps to the first layout
await swipe(1, 250); // and back, with a pause mid-swipe
await page.waitForTimeout(800);
// ACC page: a custom gap.
const accAt = (Date.now() - t0) / 1000;
await page.click('nav[aria-label="Main"] button:has-text("ACC")');
await page.waitForTimeout(800);
await page.getByRole('radio', { name: 'Distance (m)' }).click();
await page.getByLabel('Custom distance in metres').fill('35');
await page.waitForTimeout(700);
await page.getByRole('button', { name: 'Use custom gap' }).click();
await page.waitForTimeout(1500);
await page.click('nav[aria-label="Main"] button:has-text("Drive")');
await page.waitForTimeout(2500);
await ctx.close();
await browser.close();
await server.close();
const webm = join(tmp, readdirSync(tmp).find((f) => f.endsWith('.webm')));
const gif = (name, filters, from, to) => {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(from), ...(to ? ['-to', String(to)] : []), '-i', webm, '-vf', `${filters},split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, join(outDir, name)], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log(`wrote ${join(outDir, name)}`);
};
// Cluster panel and road strip (right of the side navigation), from Auto Drive on to just before the ACC page.
gif('cluster-transitions.gif', 'crop=900:430:112:84,fps=12,scale=640:-1:flags=lanczos', 2.5, accAt);
gif('acc-page.gif', 'fps=8,scale=640:-1:flags=lanczos', accAt, null);
