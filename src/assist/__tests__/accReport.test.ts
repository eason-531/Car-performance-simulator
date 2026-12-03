import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import type { VehicleSpec } from '../../data/types';
import { FIXED_DT } from '../../physics/constants';
import { VehicleSimulator } from '../../physics/simulator';
import { kmhToMs, msToKmh } from '../../physics/units';
import { VEHICLES, lexus, sim, skoda } from '../../test-helpers';
import { GAP_PRESETS, SIM_DEFAULT_POLICY, policyText, targetGapM, type GapPolicy } from '../accGap';
import { AUTO_DRIVE_DEFAULTS, AutoDriveController, plantModel } from '../autoDrive';
import { LiveDriveLoop, PEDAL_RATE } from '../liveDrive';

/**
 * ACC gap run report (docs/cluster-review/acc-gap-runs.md): reproducible traffic and controller runs for
 * every gap choice. Generated with `npm run generate:acc-report`; skipped in normal test runs (the same
 * behaviour is asserted in accGap.test.ts and accDefault.test.ts).
 */
const OUT = 'docs/cluster-review/acc-gap-runs.md';
const nevera = VEHICLES.find((v) => v.id === '2022-rimac-nevera-eu-coupe-awd-ev')!;
const IDLE = { throttle: 0, brake: 0 };
const steps = (s: number) => Math.round(s / FIXED_DT);
const SETTINGS: [string, GapPolicy][] = [
  ['Default (simulator 2.0 s)', SIM_DEFAULT_POLICY],
  ...GAP_PRESETS.map((p) => [`${p.bars} bar${p.bars > 1 ? 's' : ''} (${p.timeGapS.toFixed(1)} s)`, { kind: 'time', timeGapS: p.timeGapS }] as [string, GapPolicy]),
  ['Custom 3.2 s', { kind: 'time', timeGapS: 3.2 }],
  ['Custom 30 m', { kind: 'distance', distanceM: 30 }],
  ['Custom 70 m', { kind: 'distance', distanceM: 70 }],
];
const f1 = (v: number) => v.toFixed(1);

function steady(spec: VehicleSpec, gap: GapPolicy, kmh: number) {
  const v = sim(spec);
  const s = new VehicleSimulator(v);
  const c = new AutoDriveController(plantModel(v), AUTO_DRIVE_DEFAULTS, gap);
  c.engage(0);
  const applied = { throttle: 0, brake: 0 };
  let lx = 300 + 4.6;
  let gapM = 0;
  for (let i = 0; i < steps(120); i++) {
    gapM = lx - 4.6 - s.state.distance;
    const cmd = c.update(FIXED_DT, { speed: s.state.speed, accel: s.state.accelFiltered }, { id: 1, gapM, speedMs: kmhToMs(kmh), cutIn: false });
    applied.throttle += Math.max(-PEDAL_RATE * FIXED_DT, Math.min(PEDAL_RATE * FIXED_DT, cmd.throttle - applied.throttle));
    applied.brake += Math.max(-PEDAL_RATE * FIXED_DT, Math.min(PEDAL_RATE * FIXED_DT, cmd.brake - applied.brake));
    s.step(FIXED_DT, applied);
    lx += kmhToMs(kmh) * FIXED_DT;
  }
  return { gapM, speedKmh: msToKmh(s.state.speed), targetM: targetGapM(gap, s.state.speed) };
}

function cutInRun(gap: GapPolicy) {
  const loop = new LiveDriveLoop(sim(lexus), 'auto', { trafficMode: 'cut-in', seed: 1, gap });
  loop.engage();
  let followGap: number | null = null;
  let minGap = Infinity;
  let maxDecel = 0;
  const phases: string[] = [];
  let last = '';
  let fullAgainAt: number | null = null;
  let doneAt: number | null = null;
  for (let i = 0; i < steps(150); i++) {
    loop.step(IDLE);
    const t = loop.trafficView();
    if (t.phase !== last) {
      if (last === 'approach' && t.phase === 'cut-in') followGap = t.lead?.gapM ?? null;
      phases.push(`${t.phase} ${f1(loop.time)} s`);
      last = t.phase ?? '';
      if (t.phase === 'done') doneAt = loop.time;
    }
    if (t.lead) minGap = Math.min(minGap, t.lead.gapM);
    maxDecel = Math.max(maxDecel, -loop.sim.state.accelFiltered);
    if (doneAt !== null && fullAgainAt === null && loop.autoDriveView().throttle === 1) fullAgainAt = loop.time - doneAt;
    if (fullAgainAt !== null && loop.time > (doneAt ?? 0) + 3) break;
  }
  return { followGap, minGap, maxDecel, phases, outcome: last, fullAgainAt };
}

function stopAndGo(gap: GapPolicy) {
  const loop = new LiveDriveLoop(sim(skoda), 'auto', { trafficMode: 'stuck', seed: 3, gap });
  loop.engage();
  let was = true;
  let cutAt = -100;
  const stops: number[] = [];
  let minGap = Infinity;
  for (let i = 0; i < steps(120); i++) {
    loop.step(IDLE);
    const l = loop.trafficView().lead;
    if (l) minGap = Math.min(minGap, l.gapM);
    if (l?.cutIn) cutAt = loop.time;
    const st = loop.sim.state.speed === 0;
    if (st && !was && l && loop.time - cutAt > 10) stops.push(l.gapM);
    was = st;
  }
  return { stops, minGap, km: loop.sim.state.distance / 1000 };
}

function midSwitch(from: GapPolicy, to: GapPolicy) {
  const v = sim(lexus);
  const s = new VehicleSimulator(v);
  const c = new AutoDriveController(plantModel(v), AUTO_DRIVE_DEFAULTS, from);
  c.engage(0);
  const applied = { throttle: 0, brake: 0 };
  let lx = 304.6;
  const vL = kmhToMs(100);
  let prev: number | null = null;
  let step = 0;
  let jerk = 0;
  let peak = 0;
  let braked = false;
  let gapAt = 0;
  for (let i = 0; i < steps(140); i++) {
    const t = i * FIXED_DT;
    if (Math.abs(t - 80) < FIXED_DT / 2) {
      c.setGapPolicy(to, s.state.speed);
      gapAt = lx - 4.6 - s.state.distance;
    }
    const cmd = c.update(FIXED_DT, { speed: s.state.speed, accel: s.state.accelFiltered }, { id: 1, gapM: lx - 4.6 - s.state.distance, speedMs: vL, cutIn: false });
    if (t >= 80) {
      if (prev !== null && cmd.targetAccel !== null) {
        const d = Math.abs(cmd.targetAccel - prev);
        if (Math.abs(t - 80) < 2 * FIXED_DT) step = Math.max(step, d);
        jerk = Math.max(jerk, d / FIXED_DT);
      }
      peak = Math.max(peak, Math.abs(s.state.accelFiltered));
      if (cmd.brake > 0) braked = true;
    }
    prev = cmd.targetAccel;
    applied.throttle += Math.max(-PEDAL_RATE * FIXED_DT, Math.min(PEDAL_RATE * FIXED_DT, cmd.throttle - applied.throttle));
    applied.brake += Math.max(-PEDAL_RATE * FIXED_DT, Math.min(PEDAL_RATE * FIXED_DT, cmd.brake - applied.brake));
    s.step(FIXED_DT, applied);
    lx += vL * FIXED_DT;
  }
  return { gapAt, end: lx - 4.6 - s.state.distance, target: targetGapM(to, s.state.speed), step, jerk, peak, braked };
}

function brakeCancel(gap: GapPolicy) {
  const loop = new LiveDriveLoop(sim(lexus), 'auto', { trafficMode: 'cut-in', seed: 1, gap });
  loop.engage();
  for (let i = 0; i < steps(30); i++) loop.step(IDLE);
  loop.step({ throttle: 0, brake: 0.1 });
  return { off: !loop.autoDriveEngaged, reason: loop.autoDriveView().lastDisengage?.reason ?? '—' };
}

it.skipIf(!process.env.UPDATE_GENERATED)('ACC gap run report', () => {
  const lines: string[] = [];
  lines.push('# ACC following gap: reproducible runs', '');
  lines.push('Generated by `npm run generate:acc-report` (src/assist/__tests__/accReport.test.ts). Simulation runs, fixed 1 ms steps; same seed, car, start and inputs for every setting. Distances are bumper to bumper.', '');
  lines.push('## Steady-state gap behind a constant-speed lead (controller on the real vehicle model, 120 s)', '');
  lines.push('| Setting | Lexus IS 200t @ 80 km/h | Škoda Superb @ 120 km/h | Rimac Nevera @ 100 km/h |', '| --- | --- | --- | --- |');
  for (const [name, gap] of SETTINGS) {
    const cells = ([[lexus, 80], [skoda, 120], [nevera, 100]] as [VehicleSpec, number][]).map(([spec, kmh]) => {
      const r = steady(spec, gap, kmh);
      return `${f1(r.gapM)} m (target ${f1(r.targetM)})`;
    });
    lines.push(`| ${name} | ${cells.join(' | ')} |`);
  }
  lines.push('', '## Cut-in test traffic (Lexus, seed 1, Taiwan 110): follow, cut-in, lead loss', '');
  lines.push('| Setting | Gap when the follow is established | Smallest gap | Peak decel | Outcome | Full throttle after lane clear |', '| --- | --- | --- | --- | --- | --- |');
  for (const [name, gap] of SETTINGS) {
    const r = cutInRun(gap);
    lines.push(`| ${name} | ${r.followGap === null ? '—' : `${f1(r.followGap)} m`} | ${f1(r.minGap)} m | ${(r.maxDecel / 9.80665).toFixed(2)} g | ${r.outcome === 'done' ? 'completed' : r.outcome === 'missed' ? 'missed (scripted car finds no safe merge gap)' : r.outcome} | ${r.fullAgainAt === null ? '—' : `${f1(r.fullAgainAt)} s`} |`);
  }
  lines.push('', 'At 1–2 bars and 30 m the scripted cut-in car cannot merge into the shorter gap under the NPC merge-safety rules (it needs about 7 m behind, its own 4.6 m and about 14 m ahead at 65 km/h), so the script reports Missed; short-gap cut-ins are covered by the controller run below and by NPC cut-ins in the Stuck runs.', '');
  lines.push('## Close cut-in at every setting (controller, Lexus 100 km/h, a 75 km/h car moves in 12 m ahead)', '');
  lines.push('| Setting | Smallest gap | Settled gap (target) |', '| --- | --- | --- |');
  for (const [name, gap] of SETTINGS) {
    const v = sim(lexus);
    const s = new VehicleSimulator(v);
    const c = new AutoDriveController(plantModel(v), AUTO_DRIVE_DEFAULTS, gap);
    c.engage(0);
    const applied = { throttle: 0, brake: 0 };
    let lx = 204.6;
    let lv = kmhToMs(100);
    let minAfter = Infinity;
    for (let i = 0; i < steps(110); i++) {
      const t = i * FIXED_DT;
      if (Math.abs(t - 60) < FIXED_DT / 2) {
        lx = s.state.distance + 12 + 4.6;
        lv = kmhToMs(75);
      }
      const g = lx - 4.6 - s.state.distance;
      if (t >= 60) minAfter = Math.min(minAfter, g);
      const cmd = c.update(FIXED_DT, { speed: s.state.speed, accel: s.state.accelFiltered }, { id: 1, gapM: g, speedMs: lv, cutIn: false });
      applied.throttle += Math.max(-PEDAL_RATE * FIXED_DT, Math.min(PEDAL_RATE * FIXED_DT, cmd.throttle - applied.throttle));
      applied.brake += Math.max(-PEDAL_RATE * FIXED_DT, Math.min(PEDAL_RATE * FIXED_DT, cmd.brake - applied.brake));
      s.step(FIXED_DT, applied);
      lx += lv * FIXED_DT;
    }
    lines.push(`| ${name} | ${f1(minAfter)} m | ${f1(lx - 4.6 - s.state.distance)} m (${f1(targetGapM(gap, s.state.speed))}) |`);
  }
  lines.push('', '## Stop-and-go (Stuck traffic, Škoda Superb, seed 3, 120 s)', '');
  lines.push('| Setting | Gaps at each stop behind the same lead | Smallest gap (incl. NPC cut-ins) | Distance |', '| --- | --- | --- | --- |');
  for (const [name, gap] of SETTINGS) {
    const r = stopAndGo(gap);
    lines.push(`| ${name} | ${r.stops.map((g) => `${f1(g)} m`).join(', ') || '—'} | ${f1(r.minGap)} m | ${(r.km * 1000).toFixed(0)} m |`);
  }
  lines.push('', '## Changing the gap mid-follow (controller, Lexus behind a 100 km/h lead, change at 80 s)', '');
  lines.push('| Change | Gap before | Gap at 140 s (target) | Step in request at the change | Peak request rate | Peak accel | Brake used |', '| --- | --- | --- | --- | --- | --- | --- |');
  const pairs: [GapPolicy, GapPolicy][] = [
    [{ kind: 'time', timeGapS: 2.5 }, { kind: 'time', timeGapS: 1 }],
    [{ kind: 'time', timeGapS: 1 }, { kind: 'time', timeGapS: 2.5 }],
    [SIM_DEFAULT_POLICY, { kind: 'distance', distanceM: 30 }],
    [{ kind: 'distance', distanceM: 30 }, { kind: 'time', timeGapS: 2.5 }],
  ];
  for (const [a, b] of pairs) {
    const r = midSwitch(a, b);
    lines.push(`| ${policyText(a)} → ${policyText(b)} | ${f1(r.gapAt)} m | ${f1(r.end)} m (${f1(r.target)}) | ${r.step.toExponential(1)} m/s² | ${r.jerk.toFixed(2)} m/s³ | ${r.peak.toFixed(2)} m/s² | ${r.braked ? 'yes' : 'no'} |`);
  }
  lines.push('', '## Brake cancellation (Cut-in test, 30 s in, brake 10 %)', '');
  lines.push('| Setting | Auto Drive off in the same step | Reason |', '| --- | --- | --- |');
  for (const [name, gap] of SETTINGS) {
    const r = brakeCancel(gap);
    lines.push(`| ${name} | ${r.off ? 'yes' : 'no'} | ${r.reason} |`);
  }
  lines.push('');
  writeFileSync(OUT, lines.join('\n'));
}, 600_000);
