#!/usr/bin/env node
/**
 * Drive mode check in the production build (Chromium, headless, 1024×768): on the Cadillac CT5-V Blackwing,
 * accelerate with W to 80 km/h, SET the game's cruise control, let it settle and read the gear and engine
 * speed in Normal, then in Sport. Then reload (the mode is still Sport and the cluster shows S), switch to the
 * Lexus IS 200t (still Sport, S) and a Tesla (still Sport selected; the cluster shows EV), and back to Normal.
 *
 *   npm run build && node scripts/drive-modes/browser-check.mjs [--out <file.json>] [--shots <dir>] [--port <n>]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const { preview } = await import(join(root, 'node_modules/vite/dist/node/index.js'));
const port = Number(args.port ?? 4198);
const server = await preview({ root, logLevel: 'error', preview: { port, strictPort: true } });
const URL = `http://localhost:${port}/#/drive`;
const CADILLAC = '2022-cadillac-ct5-v-blackwing-10at-us-sedan-rwd-10at';
const LEXUS = 'lexus-is200t-2016-tw';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const shots = args.shots ? resolve(args.shots) : null;
if (shots) mkdirSync(shots, { recursive: true });

const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
// First load only: start on the Cadillac with a fresh profile; reloads keep what the page saved.
await page.addInitScript((car) => {
  if (!sessionStorage.getItem('seeded')) {
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    localStorage.setItem('cps:v1:settings', JSON.stringify({ activeVehicleId: car }));
  }
}, CADILLAC);
await page.goto(URL);
await page.waitForSelector('.cluster__stage');

const read = () =>
  page.evaluate(() => {
    const svg = document.querySelector('.cluster__svg:not(.cluster__svg--back)') ?? document.querySelector('.cluster__svg');
    const txt = (sel) => svg?.querySelector(sel)?.textContent?.trim() ?? '';
    const mode = document.querySelector('[role="radiogroup"][aria-label="Drive mode"] [aria-checked="true"]')?.textContent ?? '';
    return {
      kmh: Number(txt('.cluster__speed').replace(/[^\d]/g, '')),
      clusterMode: txt('.cluster__mode'),
      sub: txt('.cluster__sub'),
      gear: document.querySelector('.paddles__gear-value')?.textContent?.trim() ?? '',
      driveMode: mode,
      saved: JSON.parse(localStorage.getItem('cps:v1:settings') ?? '{}').driveMode ?? null,
    };
  });
const wait = (ms) => page.waitForTimeout(ms);
const pickMode = (label) => page.locator('[role="radiogroup"][aria-label="Drive mode"] [role="radio"]', { hasText: label }).click();
const clickText = (text) => page.getByRole('button', { name: text, exact: true }).click();

async function cruise(label) {
  await clickText('Reset');
  await wait(500);
  await pickMode(label);
  await page.locator('.cluster__stage').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.down('w');
  for (let i = 0; i < 400 && (await read()).kmh < 80; i++) await wait(50);
  await page.keyboard.up('w');
  await clickText('SET');
  const samples = [];
  await wait(12_000);
  for (let i = 0; i < 10; i++) {
    samples.push(await read());
    await wait(500);
  }
  const gears = [...new Set(samples.map((s) => s.gear))];
  const rpm = samples.map((s) => Number(s.sub.replace(/[^\d]/g, ''))).filter((n) => n > 0);
  const r = { mode: label, kmh: samples.at(-1).kmh, gears, rpm: Math.round(rpm.reduce((a, b) => a + b, 0) / Math.max(1, rpm.length)), clusterMode: samples.at(-1).clusterMode, saved: samples.at(-1).saved };
  if (shots) await page.screenshot({ path: join(shots, `cruise-${label.toLowerCase()}.png`) });
  return r;
}

const results = {};
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

results.normal = await cruise('Normal');
results.sport = await cruise('Sport');
const gearNo = (g) => Number(String(g).split('/')[0]);
check(results.normal.gears.length === 1 && results.sport.gears.length === 1, `steady gear while cruising: Normal ${results.normal.gears.join(',')} · Sport ${results.sport.gears.join(',')}`);
check(gearNo(results.normal.gears[0]) > gearNo(results.sport.gears[0]), `Normal holds a higher gear than Sport (${results.normal.gears[0]} vs ${results.sport.gears[0]})`);
check(results.normal.rpm < 1700 && results.sport.rpm > 2300, `cruise rpm Normal ${results.normal.rpm} < 1700 · Sport ${results.sport.rpm} > 2300`);
check(results.normal.clusterMode === 'D' && results.sport.clusterMode === 'S', `cluster mode letter D / S (${results.normal.clusterMode} / ${results.sport.clusterMode})`);
check(results.sport.saved === 'sport', `saved setting after choosing Sport: ${results.sport.saved}`);

await page.reload();
await page.waitForSelector('.cluster__stage');
await wait(800);
results.reload = await read();
check(results.reload.driveMode === 'Sport' && results.reload.clusterMode === 'S', `after reload: ${results.reload.driveMode}, cluster ${results.reload.clusterMode}`);

for (const [car, query, expect] of [
  [LEXUS, 'Lexus IS', 'S'],
  ['tesla', 'Tesla', 'EV'],
]) {
  await page.getByRole('button', { name: /All cars/ }).click();
  await page.locator('[role="dialog"] input[type="search"]').fill(query);
  await wait(300);
  await page.locator('[role="dialog"]').getByRole('button', { name: new RegExp(`^Choose .*${query}`, 'i') }).first().click();
  await wait(1000);
  const r = await read();
  results[car] = r;
  check(r.driveMode === 'Sport' && r.clusterMode === expect, `${query}: ${r.driveMode} selected, cluster ${r.clusterMode} (want ${expect})`);
  if (shots) await page.screenshot({ path: join(shots, `switch-${query.toLowerCase()}.png`) });
}
await pickMode('Normal');
await wait(300);
results.back = await read();
check(results.back.saved === 'normal', `back to Normal saved: ${results.back.saved}`);

if (args.out) writeFileSync(resolve(args.out), JSON.stringify(results, null, 1));
console.log(JSON.stringify({ normal: results.normal, sport: results.sport }));
console.log(failures.length ? `${failures.length} failed` : 'all passed');
await browser.close();
await server.close();
process.exit(failures.length ? 1 : 0);
