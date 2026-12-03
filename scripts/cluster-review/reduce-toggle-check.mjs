#!/usr/bin/env node
/**
 * Reduce Motion switched on while the cluster is moving (Codex P3 cluster_morph_keeps_moving_after_reduce_motion_enabled),
 * on a production build in Chromium (headless; `prefers-reduced-motion` emulated, as Playwright offers it).
 *
 * Scenarios, each with Reduce Motion off at the start and switched on part-way:
 *   next arrow, switched on ~150 ms into the morph · ACC style dot from the first layout, ~150 ms in ·
 *   touch swipe (CDP touch events) switched on mid-swipe, then swiped on and released · the same, brought back and released.
 * Every animation frame records data-pos / data-target / data-layout / data-motion and the stage opacity.
 * Checks: after the first frame showing data-motion="reduced", no frame has a fractional position; the change
 * ends on the intended layout (arrow, dot) or the gesture's outcome (swipe on → next, brought back → unchanged),
 * with the selected dot agreeing; no page errors.
 *
 *   npm run build && node scripts/cluster-review/reduce-toggle-check.mjs [--dist <dir>] [--out <file.json>]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const DIST = resolve(opt('dist', join(root, 'dist')));
const VIEW = { width: 1180, height: 820 };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
if (!existsSync(join(DIST, 'index.html'))) throw new Error(`no build at ${DIST} (npm run build)`);
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = join(DIST, path === '/' ? 'index.html' : path);
  if (!file.startsWith(DIST) || !existsSync(file)) file = join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${server.address().port}/#/drive`;

const RECORDER = () => {
  window.__rec = [];
  const loop = (ts) => {
    const c = document.querySelector('.cluster');
    const st = document.querySelector('.cluster__stage');
    if (c && st) {
      const dot = document.querySelector('.cluster__dot[aria-current="true"]');
      const dots = [...document.querySelectorAll('.cluster__dot')];
      window.__rec.push({ ts, pos: +c.dataset.pos, target: +c.dataset.target, layout: +c.dataset.layout, motion: c.dataset.motion, opacity: st.style.opacity === '' ? 1 : +st.style.opacity, dot: dots.indexOf(dot) });
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
};

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const results = [];
const errors = [];

async function scenario(name, expectLayout, act) {
  const ctx = await browser.newContext({ viewport: VIEW, hasTouch: true, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.addInitScript(() => localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: 'skoda-superb-combi-lk-280', clusterLayout: 0 })));
  await page.goto(URL_);
  await page.waitForSelector('.cluster__stage');
  await page.waitForTimeout(500);
  await page.evaluate(RECORDER);
  const cdp = await ctx.newCDPSession(page);
  const box = await page.locator('.cluster__stage').boundingBox();
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: box.y + box.height * 0.5 }] });
  const reduceOn = async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    return page.evaluate(() => performance.now());
  };
  const switchedAt = await act({ page, touch, box, reduceOn });
  await page.waitForTimeout(900);
  const rec = await page.evaluate(() => window.__rec);
  await ctx.close();
  const before = rec.filter((f) => f.ts < switchedAt);
  const firstReduced = rec.findIndex((f) => f.motion === 'reduced');
  const after = firstReduced >= 0 ? rec.slice(firstReduced) : [];
  const frac = (f) => Math.abs(f.pos - Math.round(f.pos)) > 1e-4;
  const end = rec.at(-1);
  const r = {
    name,
    framesBefore: before.length,
    movingBeforeSwitch: before.filter(frac).length,
    framesAfterReduced: after.length,
    fractionalAfterReduced: after.filter(frac).length,
    firstReducedPos: after[0]?.pos ?? null,
    end: end && { pos: end.pos, layout: end.layout, target: end.target, dot: end.dot, opacity: end.opacity },
  };
  r.ok = r.movingBeforeSwitch > 0 && after.length > 0 && r.fractionalAfterReduced === 0 && end.layout === expectLayout && end.target === expectLayout && end.dot === expectLayout && end.opacity === 1;
  results.push(r);
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${name.padEnd(58)} moving before ${String(r.movingBeforeSwitch).padStart(3)} · after reduced: frames ${String(r.framesAfterReduced).padStart(3)}, fractional ${r.fractionalAfterReduced} · end layout ${end.layout} (want ${expectLayout}) dot ${end.dot}`);
}

await scenario('next arrow, Reduce Motion on ~150 ms into the morph', 1, async ({ page, reduceOn }) => {
  await page.click('button[aria-label="Next cluster layout"]');
  await page.waitForTimeout(150);
  return reduceOn();
});
await scenario('ACC dot from the first layout, on ~150 ms in', 4, async ({ page, reduceOn }) => {
  await page.click('button[aria-label="Cluster layout 5 of 5"]');
  await page.waitForTimeout(150);
  return reduceOn();
});
const swipe = (xsAfter, expect) => async ({ page, touch, box, reduceOn }) => {
  const x0 = box.x + box.width * 0.7;
  await touch('touchStart', x0);
  for (const k of [1, 2, 3, 4, 5]) {
    await touch('touchMove', x0 - k * 24);
    await page.waitForTimeout(24);
  }
  const t = await reduceOn();
  await page.waitForTimeout(50);
  for (const dx of xsAfter) {
    await touch('touchMove', x0 + dx);
    await page.waitForTimeout(24);
  }
  await page.waitForTimeout(expect === 0 ? 200 : 0);
  await touch('touchEnd', x0);
  return t;
};
await scenario('touch swipe, on mid-swipe, swiped on and released', 1, swipe([-150, -200, -260, -320, -380], 1));
await scenario('touch swipe, on mid-swipe, brought back, held and released', 0, swipe([-100, -60, -20, 0, 0], 0));

await browser.close();
server.close();
const failures = results.filter((r) => !r.ok).length;
const out = resolve(opt('out', join(here, 'out', 'reduce-toggle-check.json')));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ engine: `Chromium ${chromium.name()}`, dist: DIST, errors, failures, results }, null, 2));
console.log(`${failures} failing of ${results.length}, page errors ${errors.length} → ${out}`);
process.exit(failures || errors.length ? 1 : 0);
