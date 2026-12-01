#!/usr/bin/env node
/**
 * ACC lane view vs. the road strip vs. the simulation (Chromium, headless,
 * production build). Auto Drive follows traffic on the adaptive-cruise
 * cluster layout; at every sample the script reads, from the same rendered
 * frame, the road strip's scene (canvas.roadScene: every car's id, front
 * bumper, length and lane — the simulation's own numbers) and the lane view:
 *   · this build: the painted scene (canvas.laneScene, car ids and shapes);
 *   · the preview build before the fix (--legacy): the SVG car rectangles,
 *     matched to cars through that build's projection.
 * Checks, per frame:
 *   · every car the lane view draws is a simulated car at its simulated lane
 *     and depth (by id); no car in range is missing;
 *   · the lead highlight is on the strip's lead (same id);
 *   · no two bodies overlap unless the simulated cars overlap;
 *   · no car is drawn level with the player's car while it is ahead of the
 *     player's front bumper (the old icons were ~10 m deep and the player's
 *     car was drawn ~10 m too far forward);
 *   · every body stays between the road edges;
 *   · distant cars fade by position: no car appears or vanishes at full
 *     opacity at the far end (flashing);
 *   · a target beyond the drawn road is still marked.
 *
 *   npm run build && node scripts/cluster-review/acc-lane-check.mjs [--root <dir with dist/>] [--legacy] [--secs 40]
 *     [--traffic stuck,mid,heavy,cut-in] [--shots <dir>] [--out <file.json>]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const argv = process.argv.slice(2);
const args = Object.fromEntries(argv.reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));
const root = resolve(args.root ?? repo);
const legacy = !!args.legacy;
const secs = Number(args.secs ?? 40);
const modes = String(args.traffic ?? 'stuck,mid,heavy,cut-in').split(',');
const shots = args.shots ? resolve(args.shots) : null;
if (shots) mkdirSync(shots, { recursive: true });
const port = Number(args.port ?? 4195);
const { preview } = await import(join(repo, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port, strictPort: true } });
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();

/** In the page: one sample of both views from the same committed frame. */
function sample(legacy) {
  const road = document.querySelector('.road__canvas')?.roadScene;
  if (!road) return null;
  const bodies = road.bodies.map((b) => ({ id: b.car.id, lat: b.car.lat, front: b.car.dx, rear: b.car.dx - b.car.lengthM, lead: b.car.isLead }));
  const lead = bodies.find((b) => b.lead)?.id ?? null;
  const targetText = document.querySelector('.cluster__target-text')?.textContent ?? '';
  let lane;
  if (!legacy) {
    const s = document.querySelector('.cluster__lane')?.laneScene;
    if (!s) return { bodies, lead, lane: null };
    lane = {
      cars: s.cars.map((c) => ({ id: c.id, role: c.role, quad: c.quad, alpha: c.alpha, lat: c.lat, rear: c.rearM, front: c.frontM })),
      edges: s.edges,
      target: s.target,
    };
  } else {
    // The preview build: SVG rects; identify them through its projection (layout 4 lane box 500,190,340,340).
    const top = 50, bottom = 326, DMAX = 130, laneW = 340 / 3.1;
    const z = (d) => Math.pow(Math.min(1, Math.max(0, d) / DMAX), 0.75);
    const y = (d) => bottom - (bottom - top) * z(d);
    const sc = (d) => 1 - 0.78 * z(d);
    const playerLat = (road.player.cy - 7) / road.layout.laneH - 0.5;
    const rects = [...document.querySelectorAll('.cluster__car')].map((e) => ({ cls: e.getAttribute('class'), x: +e.getAttribute('x'), y: +e.getAttribute('y'), w: +e.getAttribute('width'), h: +e.getAttribute('height') }));
    const cars = [];
    for (const r of rects) {
      const quad = [
        [r.x, r.y + r.h],
        [r.x + r.w, r.y + r.h],
        [r.x + r.w, r.y],
        [r.x, r.y],
      ];
      if (r.cls.includes('--own')) {
        cars.push({ id: 'own', role: 'own', quad, alpha: 1, lat: playerLat, rear: -4.7, front: 0 });
        continue;
      }
      const role = r.cls.includes('--lead') ? 'lead' : 'other';
      const match = bodies.find((b) => {
        const d = Math.max(0, b.rear);
        const s = sc(d);
        return Math.abs(500 + (b.lat - playerLat) * laneW * s - s * laneW * 0.28 - r.x) < 1.5 && Math.abs(y(d) - 34 * s - r.y) < 1.5;
      });
      cars.push({ id: match ? match.id : null, role, quad, alpha: 1, lat: match?.lat ?? null, rear: match?.rear ?? null, front: match?.front ?? null });
    }
    const edges = [...document.querySelectorAll('.cluster__lane-edge')].map((l) => ['x1', 'y1', 'x2', 'y2'].map((k) => +l.getAttribute(k)));
    const t = document.querySelector('.cluster__target line');
    lane = { cars, edges, target: t ? { beyond: false, y: +t.getAttribute('y1') } : { beyond: true, y: null, missing: true } };
  }
  return { bodies, lead, lane, targetText, speed: document.querySelector('.cluster__speed')?.textContent };
}

/** Area of the intersection of two convex quads (Sutherland–Hodgman), drawing units². */
function overlapArea(a, b) {
  const area = (p) => Math.abs(p.reduce((s, q, i) => s + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0)) / 2;
  const orient = Math.sign(b.reduce((s, q, i) => s + q[0] * b[(i + 1) % b.length][1] - b[(i + 1) % b.length][0] * q[1], 0)) || 1;
  let out = a;
  for (let i = 0; i < b.length && out.length; i++) {
    const [p1, p2] = [b[i], b[(i + 1) % b.length]];
    const inside = (q) => orient * ((p2[0] - p1[0]) * (q[1] - p1[1]) - (p2[1] - p1[1]) * (q[0] - p1[0])) >= 0;
    const cut = (q, r) => {
      const d1 = (p2[0] - p1[0]) * (q[1] - p1[1]) - (p2[1] - p1[1]) * (q[0] - p1[0]);
      const d2 = (p2[0] - p1[0]) * (r[1] - p1[1]) - (p2[1] - p1[1]) * (r[0] - p1[0]);
      const t = d1 / (d1 - d2);
      return [q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t];
    };
    const inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const cur = inp[k];
      const prev = inp[(k + inp.length - 1) % inp.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    }
  }
  return out.length >= 3 ? area(out) : 0;
}

const physicallyOverlap = (a, b) => a.lat !== null && b.lat !== null && Math.abs(a.lat - b.lat) < 0.62 && a.rear < b.front && b.rear < a.front;

function analyse(samples, legacy) {
  const res = { frames: 0, carsDrawn: 0, unknownBodies: 0, wrongPlace: 0, missing: 0, leadWrong: 0, overlaps: 0, besideOwnWhileAhead: 0, offRoad: 0, pops: 0, targetBeyond: 0, targetBeyondUnmarked: 0, examples: [] };
  let prev = null;
  let prevSim = new Set();
  for (const s of samples) {
    if (!s?.lane) continue;
    res.frames++;
    const L = s.lane;
    const byId = new Map(s.bodies.map((b) => [b.id, b]));
    const own = L.cars.find((c) => c.role === 'own');
    const others = L.cars.filter((c) => c.role !== 'own');
    res.carsDrawn += others.length;
    for (const c of others) {
      const b = byId.get(c.id);
      if (!b) {
        res.unknownBodies++;
        if (res.examples.length < 6) res.examples.push({ kind: 'unknown body', speed: s.speed, quad: c.quad.map((q) => q.map((v) => +v.toFixed(1))) });
        continue;
      }
      if (!legacy && (Math.abs(b.lat - c.lat) > 1e-9 || Math.abs(b.rear - c.rear) > 1e-9 || Math.abs(b.front - c.front) > 1e-9)) res.wrongPlace++;
      if ((c.role === 'lead') !== (s.lead === c.id)) res.leadWrong++;
      // Level with the player's car (vertical overlap with its body) although its rear is clearly ahead of the player's front bumper.
      if (own && b.rear > 0.5) {
        const oy0 = Math.min(...own.quad.map((q) => q[1]));
        const oy1 = Math.max(...own.quad.map((q) => q[1]));
        const cy0 = Math.min(...c.quad.map((q) => q[1]));
        const cy1 = Math.max(...c.quad.map((q) => q[1]));
        if (cy1 > oy0 + 0.5 && cy0 < oy1 - 0.5) {
          res.besideOwnWhileAhead++;
          if (res.examples.length < 6) res.examples.push({ kind: 'drawn beside the player while ahead', id: c.id, rearM: +b.rear.toFixed(1), lat: +b.lat.toFixed(2), speed: s.speed });
        }
      }
      // Inside the road edges at the body's own height.
      if (L.edges.length >= 2) {
        const ex = (e, y) => e[0] + ((e[2] - e[0]) * (y - e[1])) / (e[3] - e[1]);
        for (const q of c.quad) {
          const xs = L.edges.map((e) => ex(e, q[1]));
          if (q[0] < Math.min(...xs) - 0.75 || q[0] > Math.max(...xs) + 0.75) {
            res.offRoad++;
            break;
          }
        }
      }
    }
    if (!legacy) {
      // Missing: a simulated car in range that the lane view does not draw (the fade's last metres excepted).
      for (const b of s.bodies) if (b.front > -6.2 && b.rear < 126 && !others.some((c) => c.id === b.id)) res.missing++;
    }
    for (let i = 0; i < L.cars.length; i++)
      for (let j = i + 1; j < L.cars.length; j++) {
        const a = L.cars[i];
        const b = L.cars[j];
        const area = overlapArea(a.quad, b.quad);
        if (area > 4 && !physicallyOverlap(a, b)) {
          res.overlaps++;
          if (res.examples.length < 6) res.examples.push({ kind: 'overlap', ids: [a.id, b.id], area: +area.toFixed(1), speed: s.speed });
        }
      }
    // Pops: a simulated car (present in both frames) that appears or vanishes far ahead at more than a third of
    // full opacity between samples. Cars the simulation spawns or removes are not the view's doing.
    const now = new Map(others.filter((c) => c.id !== null).map((c) => [c.id, c]));
    if (prev) {
      for (const [id, c] of now) if (!prev.has(id) && prevSim.has(id) && c.rear !== null && c.rear > 20 && c.alpha > 0.35) res.pops++;
      for (const [id, c] of prev) if (!now.has(id) && c.rear !== null && c.rear > 20 && c.alpha > 0.35 && byId.has(id)) res.pops++;
    }
    prev = now;
    prevSim = new Set(byId.keys());
    const tm = Number((s.targetText.match(/Target (\d+) m/) ?? [])[1]);
    if (tm > 130) {
      res.targetBeyond++;
      if (L.target?.missing || (!legacy && !L.target?.beyond)) res.targetBeyondUnmarked++;
    }
  }
  return res;
}

const results = [];
for (const mode of modes) {
  for (const gap of mode === 'mid' ? ['preset-1', 'custom-250'] : ['preset-1']) {
    const ctx = await browser.newContext({ viewport: { width: 1133, height: 744 }, deviceScaleFactor: 1, hasTouch: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const accGap = gap === 'custom-250' ? { choice: 'custom', custom: { mode: 'distance', timeS: 2, distanceM: 250 } } : { choice: gap };
    await page.addInitScript((g) => localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: '2022-cadillac-ct5-v-blackwing-10at-us-sedan-rwd-10at', clusterLayout: 4, accGap: g })), accGap);
    await page.goto(`http://localhost:${port}/#/drive`);
    await page.waitForSelector('.cluster__stage');
    await page.selectOption('select[aria-label="Traffic"]', mode);
    await page.keyboard.press('a');
    const samples = [];
    const t0 = Date.now();
    let shot = 0;
    while (Date.now() - t0 < secs * 1000) {
      await page.waitForTimeout(100);
      samples.push(await page.evaluate(sample, legacy));
      const el = (Date.now() - t0) / 1000;
      if (shots && shot < 3 && el > (shot + 1) * (secs / 4)) {
        await page.locator('.drive').screenshot({ path: join(shots, `acc-${legacy ? 'before' : 'after'}-${mode}-${gap}-${shot}.png`), clip: undefined });
        shot++;
      }
    }
    await ctx.close();
    const r = analyse(samples, legacy);
    results.push({ mode, gap, ...r, errors });
  }
}
await browser.close();
await server.close();

let failures = 0;
for (const r of results) {
  const ok = r.unknownBodies === 0 && r.wrongPlace === 0 && r.missing === 0 && r.leadWrong === 0 && r.overlaps === 0 && r.besideOwnWhileAhead === 0 && r.offRoad === 0 && r.pops === 0 && r.targetBeyondUnmarked === 0 && r.errors.length === 0;
  if (!ok) failures++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${legacy ? 'legacy' : 'build '} ${r.mode.padEnd(7)} ${r.gap.padEnd(10)} frames ${r.frames} · cars drawn ${r.carsDrawn} · unknown ${r.unknownBodies} · wrong place ${r.wrongPlace} · missing ${r.missing} · lead wrong ${r.leadWrong} · overlaps ${r.overlaps} · beside player while ahead ${r.besideOwnWhileAhead} · off road ${r.offRoad} · far pops ${r.pops} · target beyond ${r.targetBeyond} (unmarked ${r.targetBeyondUnmarked})${r.errors.length ? ' · ERR ' + r.errors.join('; ') : ''}`,
  );
  for (const e of r.examples.slice(0, 3)) console.log('      e.g.', JSON.stringify(e));
}
const out = resolve(args.out ?? join(here, `out/acc-lane-check${legacy ? '-legacy' : ''}.json`));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ browser: 'Chromium (Playwright, headless)', root, legacy, secs, failures, results }, null, 2));
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
