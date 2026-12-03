#!/usr/bin/env node
/**
 * Gauge agreement check on a production build (Chromium, headless): does the
 * drawn pointer (needle or bar marker) and the value fill show the value the
 * simulation reported for that frame?
 *
 * The page's requestAnimationFrame runs on a simulated display (60 / 120 /
 * 144 Hz, optionally with ±35 % interval jitter and 15 % dropped frames), and
 * after every drawn frame the script reads, for the engine-speed (or motor
 * power) scale and the speed scale:
 *   · the value the frame rendered (the scale's role="meter" aria-valuenow),
 *   · the needle line, the value-fill path and its stroke width and caps,
 *   · the scale's track line (the polyline every layout draws its scale on).
 * From that geometry it measures, in units of the scale (rpm for the tach):
 *   · needle position error: where the needle crosses the scale vs. the value;
 *   · needle direction error: the needle's angle vs. the scale's smooth normal
 *     at the value (a dial needle should point along the radius), expressed
 *     as the value the needle visually points at;
 *   · fill end error: where the drawn fill visibly ends (including its stroke
 *     cap) vs. the value;
 *   · fill vs needle: the two against each other.
 * Works on the single-dashboard baseline (ArcGauge, circle geometry known)
 * and on the cluster (any layout, including mid-transition, from the track).
 *
 * Runs: --mode fixed (one layout held, the scripted drive) or --mode swipe
 * (the same drive while swiping: plain, interrupted and reversed). The drive:
 * full throttle from rest through upshifts, braking, throttle reapplied, a
 * coast, then cruise at a set speed (steady input), manual paddle shifts.
 *
 *   npm run build && node scripts/cluster-review/gauge-check.mjs --root <dir with dist/> --label <name>
 *     [--mode fixed|swipe] [--layout 0-4] [--hz 60] [--jitter 0] [--drop 0] [--car <id>] [--out <file.json>]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const root = resolve(args.root ?? repo);
const label = args.label ?? 'build';
const mode = args.mode ?? 'fixed';
const layout = Number(args.layout ?? 2);
const hz = Number(args.hz ?? 60);
const jitter = Number(args.jitter ?? 0);
const drop = Number(args.drop ?? 0);
const car = args.car ?? '2022-cadillac-ct5-v-blackwing-10at-us-sedan-rwd-10at';
const port = Number(args.port ?? 4196);
const { preview } = await import(join(repo, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port, strictPort: true } });
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();

/** Simulated display; after every drawn frame (React commits in a following task) the gauges are measured. */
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
  window.__phase = '';
  let next = performance.now();
  let lastTs = null;

  const parsePts = (d) => {
    const out = [];
    const re = /[ML]\s*(-?[\d.]+)[ ,]+(-?[\d.]+)/g;
    let m;
    while ((m = re.exec(d))) out.push([+m[1], +m[2]]);
    return out;
  };
  // Index-linear position along an N-point polyline (the cluster's pointAt) and its smooth normal.
  const along = (pts, f) => {
    const n = pts.length;
    const idx = Math.min(n - 1, Math.max(0, f * (n - 1)));
    const i = Math.min(n - 2, Math.floor(idx));
    const u = idx - i;
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u];
  };
  const tangentAt = (pts, f) => {
    // Central differences at the vertices, interpolated: the direction a smooth curve through the points has there.
    const n = pts.length;
    const vt = (k) => {
      // Central differences; second-order one-sided at the two ends (a chord there is off by half a segment's angle).
      let t;
      if (k === 0) t = [-3 * pts[0][0] + 4 * pts[1][0] - pts[2][0], -3 * pts[0][1] + 4 * pts[1][1] - pts[2][1]];
      else if (k === n - 1) t = [3 * pts[n - 1][0] - 4 * pts[n - 2][0] + pts[n - 3][0], 3 * pts[n - 1][1] - 4 * pts[n - 2][1] + pts[n - 3][1]];
      else t = [pts[k + 1][0] - pts[k - 1][0], pts[k + 1][1] - pts[k - 1][1]];
      const l = Math.hypot(t[0], t[1]) || 1;
      return [t[0] / l, t[1] / l];
    };
    const idx = Math.min(n - 1, Math.max(0, f * (n - 1)));
    const i = Math.min(n - 2, Math.floor(idx));
    const u = idx - i;
    const a = vt(i);
    const b = vt(i + 1);
    const t = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    const l = Math.hypot(t[0], t[1]) || 1;
    return [t[0] / l, t[1] / l];
  };
  // Fraction along the polyline (index-linear) nearest to point q.
  const project = (pts, q) => {
    let best = { d: Infinity, f: 0 };
    const n = pts.length;
    for (let i = 0; i < n - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const vx = bx - ax;
      const vy = by - ay;
      const L = vx * vx + vy * vy || 1;
      const u = Math.max(0, Math.min(1, ((q[0] - ax) * vx + (q[1] - ay) * vy) / L));
      const d = Math.hypot(ax + vx * u - q[0], ay + vy * u - q[1]);
      if (d < best.d) best = { d, f: (i + u) / (n - 1) };
    }
    return best.f;
  };
  // Where the needle's line crosses the polyline, as a fraction: the crossing nearest the drawn needle (a rim needle
  // on a dial stops short of the line; its extension crosses the arc once near the needle and again far away).
  const crossing = (pts, p1, p2) => {
    let best = null;
    const n = pts.length;
    for (let i = 0; i < n - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const d1x = bx - ax;
      const d1y = by - ay;
      const d2x = p2[0] - p1[0];
      const d2y = p2[1] - p1[1];
      const den = d1x * d2y - d1y * d2x;
      if (Math.abs(den) < 1e-9) continue;
      const u = ((p1[0] - ax) * d2y - (p1[1] - ay) * d2x) / den;
      const v = ((p1[0] - ax) * d1y - (p1[1] - ay) * d1x) / den;
      // The scale's ends: a needle at exactly the minimum or maximum meets the line at its end point (rounding tolerance).
      if (u < (i === 0 ? -0.05 : -1e-6) || u > (i === n - 2 ? 1.05 : 1 + 1e-6)) continue;
      const off = v < 0 ? -v : v > 1 ? v - 1 : 0;
      if (best === null || off < best.off) best = { f: (i + u) / (n - 1), off };
    }
    return best ? best.f : null;
  };
  const deg = (r) => (r * 180) / Math.PI;
  const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

  function measureCluster() {
    const c = document.querySelector('.cluster');
    if (!c) return null;
    const meters = [...c.querySelectorAll('[role="meter"]')];
    const svg = c.querySelector('.cluster__svg:not(.cluster__svg--back)') ?? c.querySelector('.cluster__svg');
    // Scale groups in drawing order: static (track) for speed, drive, aux; then live (fill, needle) for the same.
    const tracks = [...svg.querySelectorAll('.cluster__track')];
    const lives = [...svg.querySelectorAll('.cluster__value')].map((v) => v.parentElement);
    const out = {};
    const names = ['speed', 'drive', 'aux'];
    // Static groups render only when visible: map the visible ones by the meter order (speed, drive, aux).
    // Each live group sits in the same order; the cluster renders all three static groups before the live ones.
    const staticGroups = tracks.map((t) => t.parentElement);
    const visible = names.filter((_, k) => k < meters.length);
    let si = 0;
    for (const name of visible) {
      const meter = meters[names.indexOf(name)];
      const g = staticGroups[si];
      const live = lives[si];
      si++;
      if (!g || !live || !meter) continue;
      const pts = parsePts(g.querySelector('.cluster__track').getAttribute('d'));
      if (pts.length < 2) continue;
      const min = +meter.getAttribute('aria-valuemin');
      const max = +meter.getAttribute('aria-valuemax');
      const value = +meter.getAttribute('aria-valuenow');
      const origin = name === 'aux' && min < 0 ? 0 : min;
      const f = (Math.min(max, Math.max(min, value)) - min) / (max - min);
      const range = max - min;
      const res = { value, f };
      const fill = live.querySelector('.cluster__value');
      const fd = fill.getAttribute('d') ?? '';
      const fp = parsePts(fd);
      const cap = getComputedStyle(fill).strokeLinecap;
      const sw = parseFloat(fill.getAttribute('stroke-width') ?? getComputedStyle(fill).strokeWidth);
      if (fp.length >= 2) {
        const e = fp[fp.length - 1];
        const fe = project(pts, e);
        const fo = (origin - min) / range;
        // A round or square cap extends the stroke by half its width beyond the end point, along the line.
        const ext = cap === 'butt' ? 0 : sw / 2;
        // Visible end: the cap extension converted to a fraction near the end.
        const seg = Math.hypot(...[0, 1].map((k) => along(pts, Math.min(1, fe + 0.001))[k] - along(pts, Math.max(0, fe - 0.001))[k])) / 0.002;
        const dirSign = fe >= fo ? 1 : -1;
        res.fillEnd = fe + (dirSign * ext) / (seg || 1);
        res.fillErr = (res.fillEnd - f) * range;
        res.cap = cap;
      } else {
        res.fillEnd = null;
        res.fillErr = Math.abs(f - (origin - min) / range) * range; // no fill drawn although the value is off the origin
      }
      const needle = live.querySelector('.cluster__needle');
      if (needle && Number(needle.parentElement.getAttribute('opacity') ?? 1) > 0.5) {
        const p1 = [+needle.getAttribute('x1'), +needle.getAttribute('y1')];
        const p2 = [+needle.getAttribute('x2'), +needle.getAttribute('y2')];
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        if (len > 1) {
          const nf = crossing(pts, p1, p2);
          if (nf !== null) res.needleErr = (nf - f) * range;
          // Direction against the smooth normal at the value point.
          const t = tangentAt(pts, f);
          const nAngle = deg(Math.atan2(p2[1] - p1[1], p2[0] - p1[0]));
          const normal = deg(Math.atan2(t[0], -t[1])); // tangent turned -90° (either sign: compare modulo 180)
          let d = wrap(nAngle - normal);
          if (d > 90) d -= 180;
          if (d < -90) d += 180;
          res.dirErrDeg = d;
          if (res.fillEnd !== null && res.needleErr !== undefined) res.fillVsNeedle = res.fillErr - res.needleErr;
        }
      }
      out[name] = res;
    }
    return { pos: +c.dataset.pos, out };
  }

  function measureOld() {
    // Baseline: ArcGauge (viewBox 200, centre 100,100, value arc r 92, 135° + 270° sweep).
    const out = {};
    for (const [name, aria] of [
      ['speed', 'Speed'],
      ['drive', 'Engine speed'],
    ]) {
      const g = document.querySelector(`.gauge[aria-label="${aria}"]`);
      if (!g) continue;
      const min = +g.getAttribute('aria-valuemin');
      const max = +g.getAttribute('aria-valuemax');
      const value = +g.getAttribute('aria-valuenow');
      const f = (Math.min(max, Math.max(min, value)) - min) / (max - min);
      const range = max - min;
      const va = 135 + 270 * f;
      const res = { value, f };
      const fill = g.querySelector('.gauge__value');
      const fp = parsePts((fill.getAttribute('d') ?? '').replace(/A[^M]*?(-?[\d.]+) (-?[\d.]+)\s*$/, 'L $1 $2'));
      const cap = getComputedStyle(fill).strokeLinecap;
      const sw = parseFloat(getComputedStyle(fill).strokeWidth);
      const ang = (x, y) => {
        let a = deg(Math.atan2(y - 100, x - 100));
        while (a < 135 - 1e-6) a += 360;
        return a;
      };
      if (fp.length >= 2) {
        const e = fp[fp.length - 1];
        const ea = ang(e[0], e[1]) + (cap === 'butt' ? 0 : deg(sw / 2 / 92));
        res.fillEnd = (ea - 135) / 270;
        res.fillErr = (res.fillEnd - f) * range;
        res.cap = cap;
      }
      const n = g.querySelector('.gauge__needle');
      const p1 = [+n.getAttribute('x1'), +n.getAttribute('y1')];
      const p2 = [+n.getAttribute('x2'), +n.getAttribute('y2')];
      res.needleErr = ((ang(p2[0], p2[1]) - va) / 270) * range;
      res.dirErrDeg = wrap(deg(Math.atan2(p2[1] - p1[1], p2[0] - p1[0])) - va);
      if (res.fillEnd !== undefined) res.fillVsNeedle = res.fillErr - res.needleErr;
      out[name] = res;
    }
    return { pos: null, out };
  }

  const record = () => {
    if (lastTs === null) return;
    const m = document.querySelector('.cluster') ? measureCluster() : measureOld();
    if (m) window.__frames.push({ t: lastTs, phase: window.__phase, ...m });
  };
  const tick = () => {
    next += (1000 / hz) * (1 + jitter * (2 * rand() - 1));
    setTimeout(
      () => {
        record();
        if (rand() < drop) {
          lastTs = null;
        } else {
          const ts = performance.now();
          lastTs = ts;
          const q = queue;
          queue = [];
          for (const { cb } of q) cb(ts);
        }
        tick();
      },
      Math.max(0, next - performance.now()),
    );
  };
  tick();
}

const ctx = await browser.newContext({ viewport: { width: 1133, height: 744 }, deviceScaleFactor: 1, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(fakeDisplay, { hz, jitter, drop, seed: 11 });
await page.addInitScript(({ car, layout }) => localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: car, clusterLayout: layout })), { car, layout });
await page.goto(`http://localhost:${port}/#/drive`);
await page.waitForSelector('.cluster__stage, .drive__cluster');
await page.waitForTimeout(400);
const phase = (p) => page.evaluate((x) => (window.__phase = x), p);
const hold = async (key, ms) => {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
};
const cdp = await ctx.newCDPSession(page);
const stage = mode === 'swipe' ? await page.locator('.cluster__stage').boundingBox() : null;
/** A touch swipe across the stage: `parts` are fractions of the stage width; `endHold` keeps the finger down at the end. */
const touchSwipe = async (parts, stepMs = 16) => {
  const y = stage.y + stage.height * 0.5;
  let x = stage.x + stage.width * 0.7;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (const p of parts) {
    const steps = 8;
    for (let k = 1; k <= steps; k++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (p * stage.width * k) / steps, y }] });
      await page.waitForTimeout(stepMs);
    }
    x += p * stage.width;
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const swipes = mode === 'swipe';
// The scripted drive (same for every build): launch through upshifts, brake, reapply, coast, steady cruise, paddles.
await phase('launch');
await page.keyboard.down('w');
if (swipes) {
  await page.waitForTimeout(700);
  await phase('launch+swipe');
  await touchSwipe([-0.3]); // plain swipe to the next layout
  await page.waitForTimeout(250);
  await touchSwipe([-0.3]); // a second swipe while the first is still settling (interrupted)
  await page.waitForTimeout(900);
  await phase('launch');
  await page.waitForTimeout(1500);
} else await page.waitForTimeout(3300);
await page.keyboard.up('w');
await phase('brake');
await page.keyboard.down('s');
if (swipes) {
  await page.waitForTimeout(200);
  await phase('brake+reverse');
  await touchSwipe([-0.22, 0.4]); // dragged one way, then back past the start (reversal)
  await page.waitForTimeout(800);
  await phase('brake');
} else await page.waitForTimeout(1200);
await page.keyboard.up('s');
await phase('reapply');
await hold('w', 1500);
await phase('coast');
await page.waitForTimeout(800);
await phase('cruise-set');
await page.click('button:text-is("SET")').catch(() => {});
await page.waitForTimeout(500);
await phase('cruise-steady');
if (swipes) {
  await page.waitForTimeout(600);
  await phase('cruise+swipe-back');
  await touchSwipe([0.3]);
  await page.waitForTimeout(300);
  await touchSwipe([0.12], 30); // short drag mid-transition (does not commit: carries on to the target)
  await page.waitForTimeout(1200);
  await phase('cruise-steady');
}
await page.waitForTimeout(2500);
await page.click('button:text-is("CANCEL")').catch(() => {});
await phase('paddles');
await page.keyboard.down('w');
await page.waitForTimeout(600);
for (const k of ['e', 'e', 'q', 'q', 'q']) {
  await page.keyboard.press(k);
  await page.waitForTimeout(450);
}
await page.keyboard.up('w');
await page.waitForTimeout(300);
const frames = await page.evaluate(() => window.__frames);
await ctx.close();
await browser.close();
await server.close();

// Summaries per phase and scale: absolute errors in scale units (rpm for the tach, km/h for speed).
const unit = (scale, v) => (scale === 'drive' ? v * 1000 : v);
const stat = (xs) => {
  if (!xs.length) return null;
  const a = xs.map(Math.abs).sort((p, q) => p - q);
  return { n: a.length, p50: +a[Math.floor(a.length / 2)].toFixed(2), p95: +a[Math.floor(a.length * 0.95)].toFixed(2), max: +a[a.length - 1].toFixed(2) };
};
const summary = {};
const phases = [...new Set(frames.map((f) => f.phase.replace(/\+.*/, '')))];
for (const scale of ['drive', 'speed']) {
  summary[scale] = {};
  for (const ph of ['all', ...phases]) {
    const fs = frames.filter((f) => f.out[scale] && (ph === 'all' || f.phase.replace(/\+.*/, '') === ph));
    summary[scale][ph] = {
      needlePos: stat(fs.filter((f) => f.out[scale].needleErr !== undefined).map((f) => unit(scale, f.out[scale].needleErr))),
      needleDirDeg: stat(fs.filter((f) => f.out[scale].dirErrDeg !== undefined).map((f) => f.out[scale].dirErrDeg)),
      fillEnd: stat(fs.filter((f) => f.out[scale].fillErr !== undefined).map((f) => unit(scale, f.out[scale].fillErr))),
      fillVsNeedle: stat(fs.filter((f) => f.out[scale].fillVsNeedle !== undefined).map((f) => unit(scale, f.out[scale].fillVsNeedle))),
    };
  }
}
// Steady input: frame-to-frame needle direction change while the value barely moves (cruise at a set speed).
const steady = frames.filter((f) => f.phase === 'cruise-steady' && f.out.drive);
let wobble = 0;
for (let i = 1; i < steady.length; i++) {
  const a = steady[i - 1].out.drive;
  const b = steady[i].out.drive;
  if (a.dirErrDeg === undefined || b.dirErrDeg === undefined) continue;
  // Direction change not explained by the value change (deg): a needle should turn 270°·Δf on a dial.
  wobble = Math.max(wobble, Math.abs(b.dirErrDeg - a.dirErrDeg));
}
// Swipe run: the cluster position must be continuous and the live values keep changing while it moves.
const moving = frames.filter((f) => f.pos !== null && Math.abs(f.pos - Math.round(f.pos)) > 1e-4);
const posJumps = [];
for (let i = 1; i < frames.length; i++) {
  if (frames[i].pos === null || frames[i - 1].pos === null) continue;
  const dt = (frames[i].t - frames[i - 1].t) / 1000;
  posJumps.push(Math.abs(frames[i].pos - frames[i - 1].pos) / Math.max(1e-3, dt));
}
const result = {
  label,
  root,
  mode,
  layout,
  car,
  display: { hz, jitter, drop },
  frames: frames.length,
  framesMoving: moving.length,
  liveValuesDuringMotion: new Set(moving.map((f) => f.out.drive?.value)).size,
  maxPosRate: posJumps.length ? +Math.max(...posJumps).toFixed(2) : null,
  steadyDirWobbleDeg: +wobble.toFixed(3),
  errors,
  summary,
};
const outFile = resolve(args.out ?? join(here, `out/gauge-${label}-${mode}-L${layout}-${hz}hz.json`));
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify({ ...result, frameLog: frames }, null, 1));
const row = (s) => (s ? `p50 ${s.p50} p95 ${s.p95} max ${s.max}` : '—');
console.log(`${label} · ${mode} · layout ${layout} · ${hz} Hz jitter ${jitter} drop ${drop} · frames ${frames.length} (moving ${moving.length}, live values while moving ${result.liveValuesDuringMotion}) · errors ${errors.length}`);
for (const scale of ['drive', 'speed']) {
  const a = summary[scale].all;
  console.log(`  ${scale.padEnd(5)} needle pos ${row(a.needlePos)} | needle dir° ${row(a.needleDirDeg)} | fill end ${row(a.fillEnd)} | fill−needle ${row(a.fillVsNeedle)}`);
}
console.log(`  steady-input needle direction wobble ${result.steadyDirWobbleDeg}° · max position rate ${result.maxPosRate} layouts/s`);
