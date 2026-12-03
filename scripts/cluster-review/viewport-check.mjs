#!/usr/bin/env node
/**
 * Live Drive layout check on the production build (Chromium, headless, touch enabled):
 * every cluster layout, Auto Drive off and on, on a paddle-equipped car (Lexus IS 200t by default; --car), at
 *   1024×768 and 1133×744 landscape (iPad sizes), 768×1024 and 744×1133 portrait, 1280×800 and 1440×900 desktop.
 * Checks: both shift paddles fully inside the viewport without scrolling and hit-testable at their centre
 * (nothing covers them); the cluster drawing's size and the smallest visible cluster text in CSS px; no
 * horizontal page scroll; the navigation fits; touch-action pan-y on the cluster. Touch: a horizontal touch
 * swipe on the cluster switches layout; a vertical touch drag on it scrolls the page instead (portrait).
 * Screenshots of each viewport go to --shots (optional).
 *
 *   npm run build && node scripts/cluster-review/viewport-check.mjs [--out <file.json>] [--shots <dir>] [--car <id>] [--port <n>]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const { preview } = await import(join(root, 'node_modules/vite/dist/node/index.js'));
const port = Number(args.port ?? 4197);
const server = await preview({ root, logLevel: 'error', preview: { port, strictPort: true } });
const URL = `http://localhost:${port}/#/drive`;
const CAR = args.car ?? 'lexus-is200t-2016-tw';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const shots = args.shots ? resolve(args.shots) : null;
if (shots) mkdirSync(shots, { recursive: true });

const VIEWPORTS = [
  [1024, 768],
  [1133, 744],
  [768, 1024],
  [744, 1133],
  [1280, 800],
  [1440, 900],
];

function measure() {
  const vw = innerWidth;
  const vh = innerHeight;
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height };
  };
  const paddle = (name) => {
    const el = document.querySelector(`button[aria-label="${name}"]`);
    if (!el) return null;
    const b = box(el);
    const hit = document.elementFromPoint(b.left + b.w / 2, b.top + b.h / 2);
    return { ...b, inside: b.top >= 0 && b.left >= 0 && b.bottom <= vh && b.right <= vw, hittable: !!hit && el.contains(hit) };
  };
  const stage = document.querySelector('.cluster__stage');
  // Smallest visible text drawn in the cluster (opacity > 0.5): font size × the element's screen scale (viewBox and group transforms).
  let minText = Infinity;
  let minWhat = '';
  for (const t of stage.querySelectorAll('text')) {
    let op = 1;
    for (let e = t; e && e !== stage; e = e.parentElement) op *= Number(e.getAttribute?.('opacity') ?? 1);
    if (op < 0.5 || getComputedStyle(t).display === 'none' || !t.textContent.trim()) continue;
    const px = parseFloat(getComputedStyle(t).fontSize) * t.getScreenCTM().a;
    if (px < minText) {
      minText = px;
      minWhat = t.textContent.trim().slice(0, 18);
    }
  }
  const speed = document.querySelector('.cluster__speed');
  const nav = [...document.querySelectorAll('.nav__item')].at(-1);
  return {
    stage: box(stage),
    stageTouchAction: getComputedStyle(stage).touchAction,
    up: paddle('Shift up'),
    down: paddle('Shift down'),
    hScroll: document.documentElement.scrollWidth > vw + 1,
    speedPx: speed ? +(parseFloat(getComputedStyle(speed).fontSize) * speed.getScreenCTM().a).toFixed(1) : null,
    minTextPx: +minText.toFixed(1),
    minTextWhat: minWhat,
    navBottom: nav ? box(nav).bottom : null,
    navFits: nav ? box(nav).bottom <= vh && box(nav).right <= vw : null,
    layout: document.querySelector('.cluster').dataset.layout,
  };
}

const results = [];
for (const [w, h] of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((car) => localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: car, clusterLayout: 0 })), CAR);
  await page.goto(URL);
  await page.waitForSelector('.cluster__stage');
  await page.selectOption('select[aria-label="Traffic"]', 'cut-in');
  await page.evaluate(() => scrollTo(0, 0));
  for (const auto of [false, true]) {
    if (auto) {
      await page.keyboard.press('a');
      await page.waitForTimeout(2500);
    }
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => scrollTo(0, 0));
      await page.click(`button[aria-label="Cluster layout ${i + 1} of 5"]`);
      await page.waitForTimeout(800);
      await page.evaluate(() => scrollTo(0, 0));
      const m = await page.evaluate(measure);
      results.push({ viewport: `${w}x${h}`, autoDrive: auto, ...m, errors: [...errors] });
      if (shots && (i === 0 || i === 4)) await page.screenshot({ path: join(shots, `${w}x${h}-${auto ? 'auto' : 'manual'}-L${i}.png`) });
    }
  }
  // Touch: a horizontal swipe on the cluster switches layout; a vertical drag scrolls the page (when it can scroll).
  const cdp = await ctx.newCDPSession(page);
  await page.evaluate(() => scrollTo(0, 0));
  const sb = await page.locator('.cluster__stage').boundingBox();
  const touch = async (points) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: points[0][0], y: points[0][1] }] });
    for (const [x, y] of points.slice(1)) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(900);
  };
  const before = await page.evaluate(() => document.querySelector('.cluster').dataset.layout);
  const cx = sb.x + sb.width * 0.7;
  const cy = sb.y + sb.height * 0.5;
  await touch(Array.from({ length: 10 }, (_, k) => [cx - k * sb.width * 0.04, cy]));
  const afterSwipe = await page.evaluate(() => document.querySelector('.cluster').dataset.layout);
  const scroll0 = await page.evaluate(() => scrollY);
  await touch(Array.from({ length: 10 }, (_, k) => [cx, cy - k * 18]));
  const afterVertical = await page.evaluate(() => ({ layout: document.querySelector('.cluster').dataset.layout, scrollY, canScroll: document.documentElement.scrollHeight > innerHeight + 4 }));
  results.push({ viewport: `${w}x${h}`, touch: { before, afterSwipe, switched: afterSwipe !== before, verticalKeptLayout: afterVertical.layout === afterSwipe, scrolled: afterVertical.scrollY > scroll0, pageCanScroll: afterVertical.canScroll } });
  await ctx.close();
}
await browser.close();
await server.close();

let failures = 0;
const lines = [];
for (const r of results) {
  if (r.touch) {
    const ok = r.touch.switched && r.touch.verticalKeptLayout && (!r.touch.pageCanScroll || r.touch.scrolled);
    if (!ok) failures++;
    lines.push(`${ok ? 'ok  ' : 'FAIL'} ${r.viewport} touch: swipe ${r.touch.before}→${r.touch.afterSwipe} · vertical drag keeps layout ${r.touch.verticalKeptLayout} · page scrolled ${r.touch.scrolled} (scrollable ${r.touch.pageCanScroll})`);
    continue;
  }
  const landscape = Number(r.viewport.split('x')[0]) > Number(r.viewport.split('x')[1]);
  const ok = r.up?.inside && r.down?.inside && r.up.hittable && r.down.hittable && !r.hScroll && r.stageTouchAction === 'pan-y' && r.minTextPx >= 9 && (!landscape || r.navFits) && r.errors.length === 0;
  if (!ok) failures++;
  lines.push(
    `${ok ? 'ok  ' : 'FAIL'} ${r.viewport} AD ${r.autoDrive ? 'on ' : 'off'} L${r.layout} · cluster ${Math.round(r.stage.w)}×${Math.round(r.stage.h)} · speed ${r.speedPx}px · min text ${r.minTextPx}px (${r.minTextWhat}) · paddles ${Math.round(r.down.top)}–${Math.round(r.down.bottom)} / ${Math.round(r.up.top)}–${Math.round(r.up.bottom)} inside ${r.up.inside && r.down.inside} hit ${r.up.hittable && r.down.hittable} · hScroll ${r.hScroll} · nav ${landscape ? r.navFits : 'bottom bar'}${r.errors.length ? ' · ERR ' + r.errors.join('; ') : ''}`,
  );
}
const out = resolve(args.out ?? join(here, 'out/viewport-check.json'));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ browser: 'Chromium (Playwright, headless, touch enabled)', car: CAR, failures, results }, null, 2));
console.log(lines.join('\n'));
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
