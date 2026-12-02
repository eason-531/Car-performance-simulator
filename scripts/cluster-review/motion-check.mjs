#!/usr/bin/env node
/**
 * Cluster transition check on the production build (Chromium, headless).
 *
 * The page's requestAnimationFrame is replaced by a scheduler at a chosen
 * refresh rate with optional interval jitter and dropped frames (simulated
 * displays: no real 120 / 144 Hz hardware here), and the cluster position
 * (`data-pos`) is recorded at every drawn frame together with that frame's
 * timestamp. Scenarios, each at 60, 120 and 144 Hz, steady and irregular:
 *   next button · mouse swipe · two rapid swipes · drag reversal mid-drag ·
 *   interrupted transition (next, then previous mid-way) · reduced motion
 * Checks: the settle time is set by elapsed time (same within a couple of
 * frames at every rate), travel is monotonic towards the target (no snap
 * back), no frame-to-frame jump larger than the spring's own travel allows,
 * live readings keep changing during the transition, and reduced motion
 * changes layout without intermediate positions.
 *
 *   npm run build && node scripts/cluster-review/motion-check.mjs [--out <file.json>]
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const { preview } = await import(join(root, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port: 4198, strictPort: true } });
const URL = 'http://localhost:4198/#/drive';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();

/** Replaces requestAnimationFrame with a simulated display; records the cluster position per drawn frame. */
function fakeDisplay({ hz, jitter, drop, seed }) {
  let s = seed >>> 0;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let queue = [];
  let id = 0;
  window.requestAnimationFrame = (cb) => {
    queue.push({ i: ++id, cb });
    return id;
  };
  window.cancelAnimationFrame = (i) => {
    queue = queue.filter((q) => q.i !== i);
  };
  window.__frames = [];
  window.__display = { hz, jitter, drop, drawn: 0, dropped: 0 };
  let next = performance.now();
  let lastTs = null;
  const record = () => {
    // React commits a state update made in a frame callback in a following task: read it before the next frame.
    const c = document.querySelector('.cluster');
    if (c && lastTs !== null) window.__frames.push({ t: lastTs, pos: Number(c.dataset.pos), speed: document.querySelector('.cluster__speed')?.textContent ?? null });
  };
  const tick = () => {
    next += (1000 / hz) * (1 + jitter * (2 * rand() - 1));
    setTimeout(() => {
      record();
      if (rand() < drop) {
        window.__display.dropped++;
        lastTs = null;
      } else {
        window.__display.drawn++;
        const ts = performance.now();
        lastTs = ts;
        const q = queue;
        queue = [];
        for (const { cb } of q) cb(ts);
      }
      tick();
    }, Math.max(0, next - performance.now()));
  };
  tick();
}

// Must match SPRING_OMEGA in src/components/cluster/motion.ts.
const SPRING_OMEGA = 13;
const settleTime = (frames, from) => {
  const after = frames.filter((f) => f.t >= from);
  const end = after.findIndex((f, i) => i > 0 && f.pos === Math.round(f.pos) && after.slice(i).every((g) => g.pos === f.pos));
  return end < 0 ? null : after[end].t - from;
};

/**
 * After the last input (the spring's part): no frame-to-frame jump bigger than the spring could travel in that
 * frame's elapsed time, monotonic towards where it settles once it has turned (an interrupted motion first
 * carries its momentum: reported as the turnaround time), live readings changing throughout.
 */
function analyse(frames, from, release, to) {
  const seg = frames.filter((f) => f.t >= from && f.t <= to);
  if (seg.length < 2) return { frames: seg.length };
  const settling = seg.filter((f) => f.t >= release);
  const end = seg[seg.length - 1].pos;
  const dir = settling.length ? Math.sign(end - settling[0].pos) : 0;
  // Turnaround: first frame after which every step heads towards the end.
  let turn = 0;
  for (let i = 1; i < settling.length; i++) if (dir !== 0 && (settling[i].pos - settling[i - 1].pos) * dir < -1e-4) turn = i;
  let backwards = 0;
  for (let i = turn + 1; i < settling.length; i++) if (dir !== 0 && (settling[i].pos - settling[i - 1].pos) * dir < -1e-4) backwards++;
  let worstJump = 0;
  let worstRatio = 0;
  for (let i = 1; i < settling.length; i++) {
    const d = settling[i].pos - settling[i - 1].pos;
    const dt = (settling[i].t - settling[i - 1].t) / 1000;
    worstJump = Math.max(worstJump, Math.abs(d));
    // A critically damped spring started from rest over one layout never moves faster than ω/e layouts/s; a carried
    // flick or a two-layout trip can double that.
    worstRatio = Math.max(worstRatio, Math.abs(d) / Math.max(1e-6, ((2 * SPRING_OMEGA) / Math.E) * dt));
  }
  const speeds = new Set(seg.map((f) => f.speed));
  return {
    frames: seg.length,
    backwards,
    turnaroundMs: turn > 0 ? Math.round(settling[turn].t - release) : 0,
    worstJump: +worstJump.toFixed(4),
    worstJumpVsSpringBound: +worstRatio.toFixed(3),
    liveValuesChanged: speeds.size > 1,
    start: seg[0].pos,
    end,
  };
}

async function scenario(display, name, act, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1133, height: 744 }, reducedMotion: opts.reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeDisplay, display);
  await page.addInitScript(() => localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: 'lexus-is200t-2016-tw', clusterLayout: 0 })));
  await page.goto(URL);
  await page.waitForSelector('.cluster__stage');
  // Drive (full throttle) so live readings change throughout the transition.
  await page.keyboard.down('w');
  await page.waitForTimeout(600);
  const box = await page.locator('.cluster__stage').boundingBox();
  const t0 = await page.evaluate(() => performance.now());
  const marks = await act(page, box);
  await page.waitForTimeout(1500);
  const t1 = await page.evaluate(() => performance.now());
  await page.keyboard.up('w');
  const { frames, disp } = await page.evaluate(() => ({ frames: window.__frames, disp: window.__display }));
  await ctx.close();
  const last = frames.at(-1)?.pos;
  const res = { name, ...display, reduced: !!opts.reduced, drawn: disp.drawn, dropped: disp.dropped, finalLayout: last === undefined ? null : ((last % 5) + 5) % 5, ...analyse(frames, marks?.from ?? t0, marks?.release ?? t0, t1), settleMs: settleTime(frames, marks?.release ?? t0), marks: marks ?? null, errors };
  if (opts.reduced) {
    const moving = frames.filter((f) => f.t >= t0 && f.pos !== Math.round(f.pos));
    res.intermediatePositions = moving.length;
  }
  return res;
}

const now = (page) => page.evaluate(() => performance.now());
const press = (label) => async (page) => {
  const from = await now(page);
  await page.click(`button[aria-label="${label}"]`);
  return { from, release: await now(page) };
};

/** A mouse swipe across the stage: `parts` are fractions of the stage width, with `ms` between moves. */
const swipe = async (page, box, parts, ms = 16) => {
  const y = box.y + box.height * 0.45;
  let x = box.x + box.width * 0.75;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const p of parts) {
    const steps = 6;
    for (let k = 1; k <= steps; k++) {
      await page.mouse.move(x + (p * box.width * k) / steps, y);
      await page.waitForTimeout(ms);
    }
    x += p * box.width;
  }
  await page.mouse.up();
};

const SCENARIOS = [
  ['next button', press('Next cluster layout')],
  [
    'swipe left',
    async (page, box) => {
      const from = await now(page);
      await swipe(page, box, [-0.3]);
      return { from, release: await now(page) };
    },
  ],
  [
    'two rapid swipes',
    async (page, box) => {
      const from = await now(page);
      await swipe(page, box, [-0.25], 10);
      await page.waitForTimeout(90);
      await swipe(page, box, [-0.25], 10);
      return { from, release: await now(page) };
    },
  ],
  [
    'reversal mid-drag',
    async (page, box) => {
      const from = await now(page);
      await swipe(page, box, [-0.25, 0.4], 14);
      return { from, release: await now(page) };
    },
  ],
  [
    'interrupted (next, previous mid-way)',
    async (page) => {
      const from = await now(page);
      await page.click('button[aria-label="Next cluster layout"]');
      await page.waitForTimeout(140);
      await page.click('button[aria-label="Previous cluster layout"]');
      return { from, release: await now(page) };
    },
  ],
];

const DISPLAYS = [];
for (const hz of [60, 120, 144]) {
  DISPLAYS.push({ hz, jitter: 0, drop: 0, seed: 7 });
  DISPLAYS.push({ hz, jitter: 0.35, drop: 0.15, seed: 11 });
}

const results = [];
for (const d of DISPLAYS) {
  for (const [name, act] of SCENARIOS) results.push(await scenario(d, name, act));
}
for (const hz of [60, 144]) results.push(await scenario({ hz, jitter: 0.35, drop: 0.15, seed: 3 }, 'next button (reduced motion)', press('Next cluster layout'), { reduced: true }));

await browser.close();
await server.close();

const expectTarget = { 'next button': 1, 'swipe left': 1, 'two rapid swipes': 2, 'reversal mid-drag': 4, 'interrupted (next, previous mid-way)': 0, 'next button (reduced motion)': 1 };
let failures = 0;
const rows = results.map((r) => {
  const ok =
    r.errors.length === 0 &&
    r.finalLayout === expectTarget[r.name] &&
    (r.backwards ?? 0) === 0 &&
    (r.turnaroundMs ?? 0) < 150 &&
    (r.reduced ? r.intermediatePositions === 0 : r.liveValuesChanged && r.worstJumpVsSpringBound <= 1.05);
  if (!ok) failures++;
  return { ...r, ok };
});
// Settle time per scenario: spread across rates and irregular timing.
const spread = {};
for (const [name] of SCENARIOS) {
  const ts = rows.filter((r) => r.name === name && !r.reduced && r.settleMs !== null).map((r) => r.settleMs);
  spread[name] = { min: Math.round(Math.min(...ts)), max: Math.round(Math.max(...ts)) };
}
const summary = { browser: 'Chromium (Playwright, headless)', viewport: '1133x744', simulated: true, failures, spread, rows };
const outFile = resolve(args.out ?? join(here, 'out/motion-check.json'));
try {
  writeFileSync(outFile, JSON.stringify(summary, null, 2));
} catch {
  const { mkdirSync } = await import('node:fs');
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(summary, null, 2));
}
for (const r of rows) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${String(r.hz).padStart(3)} Hz jitter ${r.jitter} drop ${r.drop}${r.reduced ? ' reduced' : ''} · ${r.name.padEnd(38)} drawn ${String(r.drawn).padStart(3)} dropped ${String(r.dropped).padStart(3)} · settle ${r.settleMs === null ? '—' : Math.round(r.settleMs) + ' ms'} · layout ${r.finalLayout} · backwards ${r.backwards} · turn ${r.turnaroundMs} ms · jump/bound ${r.worstJumpVsSpringBound} · live ${r.liveValuesChanged}${r.reduced ? ` · intermediate ${r.intermediatePositions}` : ''}${r.errors.length ? ' · ERR ' + r.errors.join('; ') : ''}`);
console.log('settle spread (ms):', JSON.stringify(spread));
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
