#!/usr/bin/env node
/**
 * Cluster morph check on a production build, in Chromium (Playwright, touch
 * emulation) or WebKitGTK (WebKitWebDriver + MiniBrowser under Xvfb).
 *
 * The page's own requestAnimationFrame records, at every frame, the cluster's
 * `data-pos`, `data-target`, `data-layout`, the stage opacity and the speed
 * readout's x and font size (intermediate geometry). Transitions are driven
 * separately by swipe, arrows and style dots: every adjacent pair forwards
 * (0→1→2→3→4→0, including ACC back to the first layout) and backwards, plus a
 * reversal mid-transition and a reversal mid-drag. Each transition reports how
 * many frames showed intermediate positions and intermediate geometry, whether
 * the cluster followed the finger before release, the final layout, and any
 * stage fade. `matchMedia('(prefers-reduced-motion: reduce)')` is recorded.
 *
 *   npm run build
 *   node scripts/cluster-review/morph-check.mjs --engine chromium [--reduced] [--drive] [--dist dist] [--out file.json]
 *   Xvfb :99 &   # WebKitGTK needs a display; reduced motion = GTK gtk-enable-animations=false
 *   DISPLAY=:99 node scripts/cluster-review/morph-check.mjs --engine webkitgtk [--reduced] [--drive] [--video file.mp4]
 *
 * Chromium touch is emulated (CDP Input.dispatchTouchEvent); WebKitGTK's
 * WebDriver turns touch actions into mouse pointers, so its swipes are mouse
 * drags. Neither is native iPad Safari or Chrome.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const ENGINE = opt('engine', 'chromium');
const REDUCED = flag('reduced');
const DRIVE = flag('drive');
const DIST = resolve(opt('dist', join(root, 'dist')));
const VIDEO = opt('video', null);
const VIEW = { width: 1180, height: 820 };
const WEBKIT_DIR = opt('webkit-dir', '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1');

// ---------------------------------------------------------------- static server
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

// ---------------------------------------------------------------- in-page recorder
const RECORDER = `
  window.__rec = [];
  window.__marks = [];
  const loop = (ts) => {
    const c = document.querySelector('.cluster');
    const st = document.querySelector('.cluster__stage');
    const sp = document.querySelector('.cluster__speed');
    if (c && st) {
      const tf = sp && sp.getAttribute('transform');
      window.__rec.push([ts, +c.dataset.pos, +c.dataset.target, +c.dataset.layout, st.style.opacity === '' ? 1 : +st.style.opacity,
        sp ? +(sp.getAttribute('x') ?? 0) : null, sp ? (sp.getAttribute('font-size') ?? sp.style.fontSize ?? '') + (tf ? ' ' + tf : '') : null, sp ? sp.textContent : null]);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return [matchMedia('(prefers-reduced-motion: reduce)').matches, navigator.userAgent, devicePixelRatio];
`;

// ---------------------------------------------------------------- engines
async function chromiumEngine() {
  const require = createRequire(import.meta.url);
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: VIEW, hasTouch: true, deviceScaleFactor: 1, reducedMotion: REDUCED ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: 'skoda-superb-combi-lk-280', clusterLayout: 0 })));
  await page.goto(URL_);
  await page.waitForSelector('.cluster__stage');
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return {
    name: `Chromium ${browser.version()} (Playwright, headless, emulated touch)`,
    errors,
    exec: (body) => page.evaluate(`(() => { ${body} })()`),
    tap: async (selector) => {
      const b = await page.locator(selector).boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    },
    /** Touch drag across the stage through `xs` (fractions of the stage width), `ms` between moves. */
    drag: async (xs, ms) => {
      const b = await page.locator('.cluster__stage').boundingBox();
      const y = b.y + b.height * 0.45;
      await touch('touchStart', b.x + b.width * xs[0], y);
      for (const x of xs.slice(1)) {
        await page.waitForTimeout(ms);
        await touch('touchMove', b.x + b.width * x, y);
      }
      await touch('touchEnd');
    },
    key: (k, down) => (down ? page.keyboard.down(k) : page.keyboard.up(k)),
    wait: (ms) => page.waitForTimeout(ms),
    shot: (file) => page.screenshot({ path: file }),
    close: () => browser.close(),
  };
}

async function webkitEngine() {
  const env = { ...process.env };
  if (REDUCED) {
    // WebKitGTK maps prefers-reduced-motion to GTK's gtk-enable-animations.
    const cfg = mkdtempSync(join(tmpdir(), 'gtk-reduced-'));
    mkdirSync(join(cfg, 'gtk-3.0'));
    writeFileSync(join(cfg, 'gtk-3.0', 'settings.ini'), '[Settings]\ngtk-enable-animations=false\n');
    env.XDG_CONFIG_HOME = cfg;
  }
  const port = 4600 + Math.floor(Math.random() * 300);
  const driver = spawn('WebKitWebDriver', [`--port=${port}`], { env, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, path, body) => {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        const v = await r.json();
        if (v.value && v.value.error) throw new Error(`${path}: ${v.value.error} ${v.value.message}`);
        return v.value;
      } catch (e) {
        if (i > 30 || !String(e).includes('fetch failed')) throw e;
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  };
  const s = await call('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: join(WEBKIT_DIR, 'MiniBrowser'), args: ['--automation'] } } } });
  const sid = `/session/${s.sessionId}`;
  await call('POST', `${sid}/window/rect`, { x: 0, y: 0, width: VIEW.width, height: VIEW.height });
  await call('POST', `${sid}/url`, { url: URL_ });
  const exec = (body) => call('POST', `${sid}/execute/sync`, { script: body, args: [] });
  await exec(`localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: 'skoda-superb-combi-lk-280', clusterLayout: 0 })); location.reload(); return 1`);
  for (let i = 0; i < 50 && !(await exec(`return !!document.querySelector('.cluster__stage')`).catch(() => false)); i++) await new Promise((r) => setTimeout(r, 200));
  await exec(`window.__errors = []; addEventListener('error', (e) => window.__errors.push(String(e.message))); return 1`);
  const rect = (selector) => exec(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]`);
  const pointer = (actions) => call('POST', `${sid}/actions`, { actions: [{ type: 'pointer', id: 'p', parameters: { pointerType: 'mouse' }, actions }] });
  return {
    name: `WebKitGTK ${s.capabilities.browserVersion} (MiniBrowser, Xvfb, mouse pointer)`,
    errors: [],
    exec: (body) => exec(body),
    tap: async (selector) => {
      const [x, y, w, h] = await rect(selector);
      await pointer([{ type: 'pointerMove', x: Math.round(x + w / 2), y: Math.round(y + h / 2), duration: 0 }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }]);
    },
    drag: async (xs, ms) => {
      const [x, y, w, h] = await rect('.cluster__stage');
      const py = Math.round(y + h * 0.45);
      const acts = [{ type: 'pointerMove', x: Math.round(x + w * xs[0]), y: py, duration: 0 }, { type: 'pointerDown', button: 0 }];
      for (const f of xs.slice(1)) acts.push({ type: 'pointerMove', x: Math.round(x + w * f), y: py, duration: ms });
      acts.push({ type: 'pointerUp', button: 0 });
      await pointer(acts);
    },
    key: (k, down) => call('POST', `${sid}/actions`, { actions: [{ type: 'key', id: 'k', actions: [{ type: down ? 'keyDown' : 'keyUp', value: k }] }] }),
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    shot: async (file) => writeFileSync(file, Buffer.from(await call('GET', `${sid}/screenshot`), 'base64')),
    close: async () => {
      await call('DELETE', sid).catch(() => {});
      driver.kill();
    },
  };
}

// ---------------------------------------------------------------- run
const eng = ENGINE === 'webkitgtk' ? await webkitEngine() : await chromiumEngine();
let video = null;
if (VIDEO && ENGINE === 'webkitgtk') {
  video = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'x11grab', '-framerate', '60', '-video_size', `${VIEW.width}x${VIEW.height}`, '-i', `${process.env.DISPLAY}+0,0`, '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', VIDEO], { stdio: ['pipe', 'ignore', 'inherit'] });
}
const [reducedMatches, ua, dpr] = await eng.exec(RECORDER);
const now = () => eng.exec('return performance.now()');
const mark = async (name) => {
  const t = await now();
  await eng.exec(`window.__marks.push([${JSON.stringify(name)}, ${t}]); return 1`);
  return t;
};
const state = () => eng.exec(`const c = document.querySelector('.cluster'); return [+c.dataset.pos, +c.dataset.target, +c.dataset.layout]`);
const settle = async () => {
  for (let i = 0; i < 40; i++) {
    const [pos] = await state();
    await eng.wait(120);
    const [pos2] = await state();
    if (pos === pos2 && pos === Math.round(pos)) return;
  }
};

const NEXT = 'button[aria-label="Next cluster layout"]';
const PREV = 'button[aria-label="Previous cluster layout"]';
const DOT = (i) => `button[aria-label="Cluster layout ${i + 1} of 5"]`;
const transitions = [];
const run = async (name, method, from, expect, act) => {
  await settle();
  const before = await state();
  const t0 = await mark(name);
  const r = await act();
  await eng.wait(1300);
  await settle();
  const after = await state();
  transitions.push({ name, method, from, expect, before: before[2], t0, release: r?.release ?? t0, after: { layout: after[2], target: after[1] } });
};
const dragTimed = async (xs, ms) => {
  await eng.drag(xs, ms);
  return { release: await now() };
};

if (DRIVE) await eng.key('w', true);
await eng.wait(DRIVE ? 1500 : 300);
for (let i = 0; i < 5; i++) await run(`arrow next ${i}→${(i + 1) % 5}`, 'arrow', i, (i + 1) % 5, () => eng.tap(NEXT));
for (let i = 0; i < 5; i++) await run(`arrow prev ${(5 - i) % 5}→${(9 - i) % 5}`, 'arrow', (5 - i) % 5, (9 - i) % 5, () => eng.tap(PREV));
for (let i = 0; i < 5; i++) await run(`dot ${i}→${(i + 1) % 5}`, 'dot', i, (i + 1) % 5, () => eng.tap(DOT((i + 1) % 5)));
for (let i = 0; i < 5; i++) await run(`dot ${(5 - i) % 5}→${(9 - i) % 5}`, 'dot', (5 - i) % 5, (9 - i) % 5, () => eng.tap(DOT((9 - i) % 5)));
const SWIPE_L = [0.75, 0.7, 0.64, 0.58, 0.52, 0.46, 0.4, 0.35];
const SWIPE_R = SWIPE_L.map((x) => 1 - x);
for (let i = 0; i < 5; i++) await run(`swipe left ${i}→${(i + 1) % 5}`, 'swipe', i, (i + 1) % 5, () => dragTimed(SWIPE_L, 24));
for (let i = 0; i < 5; i++) await run(`swipe right ${(5 - i) % 5}→${(9 - i) % 5}`, 'swipe', (5 - i) % 5, (9 - i) % 5, () => dragTimed(SWIPE_R, 24));
await run('arrow next then prev at 150 ms (reverse mid-transition)', 'arrow', 0, 0, async () => {
  await eng.tap(NEXT);
  await eng.wait(150);
  await eng.tap(PREV);
  return { release: await now() };
});
await run('swipe left then swipe right mid-transition', 'swipe', 0, 0, async () => {
  await eng.drag(SWIPE_L, 16);
  await eng.wait(120);
  await eng.drag(SWIPE_R, 16);
  return { release: await now() };
});
// Reverse mid-drag: back to where the finger took hold and held still → stays; flicked back past it → the previous layout (by design).
await run('drag left, back to the start, hold, release (reverse mid-drag)', 'swipe', 0, 0, () => dragTimed([0.6, 0.55, 0.5, 0.45, 0.4, 0.45, 0.5, 0.55, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6], 24));
await run('drag left, then flick back past the start (reverse mid-drag)', 'swipe', 0, 4, () => dragTimed([0.6, 0.55, 0.5, 0.45, 0.4, 0.5, 0.6, 0.7, 0.8], 24));
await run('dot 4→0 (ACC to first) forward way round', 'dot', 4, 0, async () => {
  await eng.tap(DOT(4));
  await eng.wait(1300);
  await settle();
  await mark('dot 4→0 (ACC to first) forward way round');
  await eng.tap(DOT(0));
  return { release: await now() };
});
if (DRIVE) await eng.key('w', false);
const { rec, marks, errs } = await eng.exec(`return { rec: window.__rec, marks: window.__marks, errs: window.__errors || [] }`);
if (video) {
  video.stdin.write('q');
  await new Promise((r) => video.on('close', r));
}
await eng.close();
server.close();

// ---------------------------------------------------------------- analysis
const frames = rec.map(([t, pos, target, layout, opacity, sx, sfs, speed]) => ({ t, pos, target, layout, opacity, sx, sfs, speed }));
const last = transitions[transitions.length - 1];
last.t0 = marks.filter((m) => m[0] === last.name).at(-1)[1];
const rows = transitions.map((tr, k) => {
  const end = k + 1 < transitions.length ? transitions[k + 1].t0 : Infinity;
  const seg = frames.filter((f) => f.t >= tr.t0 && f.t < end);
  const pre = seg.filter((f) => f.t < tr.release);
  const moving = seg.filter((f) => Math.abs(f.pos - Math.round(f.pos)) > 1e-4);
  const startX = seg[0]?.sx;
  const endX = seg.at(-1)?.sx;
  const geo = new Set(seg.map((f) => `${f.sx}|${f.sfs}`));
  // Geometry strictly between the endpoints: speed readout x not equal to either end (layouts 0..4 place it differently).
  const between = seg.filter((f) => f.sx !== startX && f.sx !== endX).length;
  let maxStep = 0;
  for (let i = 1; i < seg.length; i++) maxStep = Math.max(maxStep, Math.abs(seg[i].pos - seg[i - 1].pos));
  const speeds = new Set(seg.map((f) => f.speed));
  const minOpacity = Math.min(...seg.map((f) => f.opacity));
  // Reduced motion: the first frame that shows a new layout (a full-opacity frame there is the flash before the fade).
  const firstNew = seg.find((f, i) => i > 0 && f.layout !== seg[0].layout);
  const r = {
    name: tr.name,
    method: tr.method,
    before: tr.before,
    expect: tr.expect,
    finalLayout: tr.after.layout,
    finalTarget: tr.after.target,
    frames: seg.length,
    intermediatePosFrames: moving.length,
    intermediateGeometryFrames: between,
    distinctGeometry: geo.size,
    followedBeforeRelease: pre.filter((f) => Math.abs(f.pos - Math.round(f.pos)) > 1e-4).length,
    maxPosStepPerFrame: +maxStep.toFixed(3),
    minStageOpacity: minOpacity,
    firstNewLayoutOpacity: firstNew ? firstNew.opacity : null,
    liveSpeedValues: speeds.size,
  };
  const reachedRight = r.finalLayout === tr.expect && r.finalTarget === tr.expect;
  const roundTrip = tr.before === tr.expect;
  r.ok = REDUCED
    ? reachedRight && r.intermediatePosFrames === 0 && (roundTrip || (r.minStageOpacity < 1 && r.firstNewLayoutOpacity !== null && r.firstNewLayoutOpacity < 1))
    : reachedRight && r.intermediatePosFrames >= 5 && (roundTrip || r.intermediateGeometryFrames >= 3) && r.maxPosStepPerFrame < 0.5 && (tr.method !== 'swipe' || r.followedBeforeRelease > 0) && r.minStageOpacity === 1;
  return r;
});
const failures = rows.filter((r) => !r.ok).length;
const summary = { engine: eng.name, ua, dpr, url: URL_, dist: DIST, reducedRequested: REDUCED, matchMediaReduce: reducedMatches, driving: DRIVE, viewport: VIEW, frames: frames.length, pageErrors: [...eng.errors, ...errs], failures, rows };
const out = resolve(opt('out', join(here, 'out', `morph-${ENGINE}${REDUCED ? '-reduced' : ''}${DRIVE ? '-drive' : ''}.json`)));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ ...summary, rawFrames: flag('raw') ? frames : undefined, marks }, null, 2));
console.log(`${eng.name} · matchMedia(reduce) ${reducedMatches} · ${DRIVE ? 'driving' : 'parked'} · ${frames.length} frames · page errors ${summary.pageErrors.length}`);
for (const r of rows) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name.padEnd(70)} ${r.before}→${r.finalLayout} (want ${r.expect}) · moving ${String(r.intermediatePosFrames).padStart(3)} · geometry between ${String(r.intermediateGeometryFrames).padStart(3)} · follow ${String(r.followedBeforeRelease).padStart(2)} · max step ${r.maxPosStepPerFrame} · min opacity ${+r.minStageOpacity.toFixed(3)}${REDUCED ? ` · first new-layout frame opacity ${r.firstNewLayoutOpacity === null ? '—' : +r.firstNewLayoutOpacity.toFixed(3)}` : ''} · speeds ${r.liveSpeedValues}`);
console.log(`${failures} failing of ${rows.length} → ${out}`);
process.exit(failures ? 1 : 0);
