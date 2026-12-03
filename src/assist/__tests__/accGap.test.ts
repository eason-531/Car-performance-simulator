import { describe, expect, it } from 'vitest';
import type { VehicleSpec } from '../../data/types';
import { FIXED_DT } from '../../physics/constants';
import { VehicleSimulator } from '../../physics/simulator';
import { kmhToMs, msToKmh } from '../../physics/units';
import { VEHICLES, lexus, sim, skoda } from '../../test-helpers';
import {
  CUSTOM_DISTANCE_RANGE_M,
  CUSTOM_TIME_RANGE_S,
  GAP_PRESETS,
  SIM_DEFAULT_POLICY,
  STANDSTILL_GAP_M,
  defaultAccGap,
  fmtGapS,
  normaliseDistance,
  normaliseTime,
  resolveGap,
  sanitizeAccGap,
  targetGapM,
  type GapPolicy,
} from '../accGap';
import { AUTO_DRIVE_DEFAULTS, AutoDriveController, plantModel, type AutoDriveCommand } from '../autoDrive';
import { defaultGapFor, factoryAcc, timeGapFromDistance } from '../factoryAcc';
import { LiveDriveLoop, PEDAL_RATE, type DriverInput } from '../liveDrive';
import type { LeadInfo } from '../traffic';

const nevera = VEHICLES.find((v) => v.id === '2022-rimac-nevera-eu-coupe-awd-ev')!;
const IDLE: DriverInput = { throttle: 0, brake: 0 };
const steps = (s: number) => Math.round(s / FIXED_DT);
const PRESET_POLICIES: GapPolicy[] = GAP_PRESETS.map((p) => ({ kind: 'time', timeGapS: p.timeGapS }));

interface Sample {
  t: number;
  v: number;
  accel: number;
  gap: number | null;
  cmd: AutoDriveCommand;
}

/** Controller on the real vehicle simulator behind a scripted lead (pedal smoothing as in Live Drive). */
function drive(
  spec: VehicleSpec,
  seconds: number,
  gap: GapPolicy,
  lead: { gapM: number; kmh: number },
  script?: (t: number, c: AutoDriveController, l: { x: number; v: number; present: boolean }, ego: { speed: number; x: number }) => void,
): Sample[] {
  const v = sim(spec);
  const s = new VehicleSimulator(v);
  const c = new AutoDriveController(plantModel(v), AUTO_DRIVE_DEFAULTS, gap);
  c.engage(0);
  const applied = { throttle: 0, brake: 0 };
  const l = { x: lead.gapM + 4.6, v: kmhToMs(lead.kmh), present: true };
  const out: Sample[] = [];
  const maxDelta = PEDAL_RATE * FIXED_DT;
  for (let i = 0; i < seconds / FIXED_DT; i++) {
    const t = i * FIXED_DT;
    script?.(t, c, l, { speed: s.state.speed, x: s.state.distance });
    const info: LeadInfo | null = l.present ? { id: 1, gapM: l.x - 4.6 - s.state.distance, speedMs: l.v, cutIn: false } : null;
    const cmd = c.update(FIXED_DT, { speed: s.state.speed, accel: s.state.accelFiltered }, info);
    applied.throttle += Math.max(-maxDelta, Math.min(maxDelta, cmd.throttle - applied.throttle));
    applied.brake += Math.max(-maxDelta, Math.min(maxDelta, cmd.brake - applied.brake));
    s.step(FIXED_DT, applied);
    l.x += l.v * FIXED_DT;
    out.push({ t, v: s.state.speed, accel: s.state.accelFiltered, gap: info?.gapM ?? null, cmd });
  }
  return out;
}


describe('ACC gap settings: saved data, presets and the per-car default', () => {
  it('an untouched or damaged save keeps Default; a custom choice without a saved custom gap falls back to Default', () => {
    for (const raw of [undefined, null, 3, 'x', {}, { choice: 'bogus' }, { choice: 'custom' }, { choice: 'custom', custom: { mode: 'time', timeS: 'a' } }]) {
      expect(sanitizeAccGap(raw)).toEqual(defaultAccGap());
    }
    expect(defaultAccGap()).toEqual({ choice: 'default', custom: null });
    expect(sanitizeAccGap({ choice: 'preset-4', custom: null })).toEqual({ choice: 'preset-4', custom: null });
    // Values are clamped to the accepted range and rounded to the input resolution.
    expect(sanitizeAccGap({ choice: 'custom', custom: { mode: 'time', timeS: 9.87, distanceM: 1 } })).toEqual({
      choice: 'custom',
      custom: { mode: 'time', timeS: CUSTOM_TIME_RANGE_S[1], distanceM: CUSTOM_DISTANCE_RANGE_M[0] },
    });
    // Any time gap from 0 s, to the hundredth (the owner asked for gaps below 0.5 s).
    expect(CUSTOM_TIME_RANGE_S[0]).toBe(0);
    expect(normaliseTime(1.264)).toBe(1.26);
    expect(normaliseTime(0.1)).toBe(0.1);
    expect(normaliseTime(0.25)).toBe(0.25);
    expect(normaliseTime(0)).toBe(0);
    expect(Object.is(normaliseTime(-0.4), 0)).toBe(true);
    expect(sanitizeAccGap({ choice: 'custom', custom: { mode: 'time', timeS: 0.05, distanceM: 40 } }).custom!.timeS).toBe(0.05);
    expect([2, 0.3, 0.25, 0, 0.05, 1.5].map(fmtGapS)).toEqual(['2.0', '0.3', '0.25', '0.0', '0.05', '1.5']);
    // Decimal ties round half up, whatever binary floating point makes of them (Codex: 0.145 used to give 0.14).
    expect([0.005, 0.015, 0.145, 1.005, 2.675, 0.125, 4.995].map(normaliseTime)).toEqual([0.01, 0.02, 0.15, 1.01, 2.68, 0.13, 5]);
    expect([0.1449, 0.1451, 0.0049, 1.0049, 2.6749].map(normaliseTime)).toEqual([0.14, 0.15, 0, 1, 2.67]);
    expect([0.14, 0.25, 3.33, 5].map(normaliseTime)).toEqual([0.14, 0.25, 3.33, 5]);
    expect(normaliseTime(Number.NaN)).toBeNull();
    expect(normaliseDistance(42.6)).toBe(43);
    expect(normaliseDistance(999)).toBe(CUSTOM_DISTANCE_RANGE_M[1]);
  });

  it('offers four ordered presets and resolves each choice to its policy', () => {
    expect(GAP_PRESETS.map((p) => p.bars)).toEqual([1, 2, 3, 4]);
    const times = GAP_PRESETS.map((p) => p.timeGapS);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(new Set(times).size).toBe(4);
    const def = defaultGapFor(lexus.id);
    expect(resolveGap({ choice: 'preset-2', custom: null }, def)).toMatchObject({ policy: { kind: 'time', timeGapS: 1.5 }, bars: 2 });
    expect(resolveGap({ choice: 'custom', custom: { mode: 'distance', timeS: 1.8, distanceM: 40 } }, def)).toMatchObject({ policy: { kind: 'distance', distanceM: 40 }, bars: null, label: 'Custom' });
    expect(resolveGap(defaultAccGap(), def)).toMatchObject({ choice: 'default', policy: SIM_DEFAULT_POLICY, label: 'Default · simulator' });
  });

  it('labels which default applies: the Superb has no factory ACC, unverified cars keep the simulator default', () => {
    expect(factoryAcc(skoda.id).status).toBe('none');
    expect(defaultGapFor(skoda.id)).toMatchObject({ source: 'simulator', policy: SIM_DEFAULT_POLICY, label: 'Simulator default' });
    expect(defaultGapFor(skoda.id).reason).toMatch(/no factory adaptive cruise control/);
    expect(factoryAcc(lexus.id).status).toBe('unknown');
    expect(defaultGapFor(lexus.id).reason).toMatch(/could not be verified/);
    expect(defaultGapFor(nevera.id).policy).toEqual(SIM_DEFAULT_POLICY);
    // A documented distance at a speed converts to the simulator's time-gap law.
    expect(timeGapFromDistance(50, 80)).toBe(2);
  });

  it('time gaps grow with speed from the standstill minimum; a fixed distance does not', () => {
    expect(targetGapM({ kind: 'time', timeGapS: 1.5 }, 0)).toBe(STANDSTILL_GAP_M);
    expect(targetGapM({ kind: 'time', timeGapS: 1.5 }, 30)).toBe(STANDSTILL_GAP_M + 45);
    expect(targetGapM({ kind: 'distance', distanceM: 40 }, 0)).toBe(40);
    expect(targetGapM({ kind: 'distance', distanceM: 40 }, 30)).toBe(40);
  });
});

describe('ACC gap settings change actual following', () => {
  it.each([
    ['Lexus IS 200t', lexus, 80],
    ['Škoda Superb', skoda, 120],
    ['Rimac Nevera', nevera, 100],
  ] as [string, VehicleSpec, number][])('the four presets settle at distinct, ordered gaps behind the same lead (%s at %i km/h)', (_, spec, kmh) => {
    const gaps = PRESET_POLICIES.map((p) => {
      const run = drive(spec, 120, p, { gapM: 250, kmh });
      const end = run[run.length - 1];
      expect(Math.abs(msToKmh(end.v) - kmh)).toBeLessThan(1);
      // Settled at the preset's target: standstill gap + time gap × speed.
      expect(Math.abs(end.gap! - targetGapM(p, end.v))).toBeLessThan(2);
      return end.gap!;
    });
    for (let i = 1; i < gaps.length; i++) expect(gaps[i] - gaps[i - 1]).toBeGreaterThan(0.4 * kmhToMs(kmh) * 0.9);
  }, 60_000);

  it('custom time gap and custom fixed distance both change the steady-state gap; the fixed distance holds at every speed', () => {
    for (const kmh of [60, 120]) {
      const time = drive(lexus, 120, { kind: 'time', timeGapS: 3.2 }, { gapM: 300, kmh });
      const tEnd = time[time.length - 1];
      expect(Math.abs(tEnd.gap! - (STANDSTILL_GAP_M + 3.2 * kmhToMs(kmh)))).toBeLessThan(2.5);
      const dist = drive(lexus, 120, { kind: 'distance', distanceM: 25 }, { gapM: 300, kmh });
      const dEnd = dist[dist.length - 1];
      expect(Math.abs(dEnd.gap! - 25)).toBeLessThan(1.5);
      // Not the default either way.
      expect(Math.abs(dEnd.gap! - targetGapM(SIM_DEFAULT_POLICY, dEnd.v))).toBeGreaterThan(5);
    }
  }, 60_000);

  it.each([
    ['2.5 s → 1.0 s', { kind: 'time', timeGapS: 2.5 }, { kind: 'time', timeGapS: 1 }],
    ['1.0 s → 2.5 s', { kind: 'time', timeGapS: 1 }, { kind: 'time', timeGapS: 2.5 }],
    ['2.0 s → 30 m', { kind: 'time', timeGapS: 2 }, { kind: 'distance', distanceM: 30 }],
    ['30 m → 2.5 s', { kind: 'distance', distanceM: 30 }, { kind: 'time', timeGapS: 2.5 }],
  ] as [string, GapPolicy, GapPolicy][])('a new gap chosen mid-follow blends in without a step or a brake (%s)', (_, from, to) => {
    const kmh = 100;
    const run = drive(lexus, 140, from, { gapM: 300, kmh }, (t, c, _l, ego) => {
      if (Math.abs(t - 80) < FIXED_DT / 2) c.setGapPolicy(to, ego.speed);
    });
    const before = run.filter((x) => x.t > 75 && x.t < 80);
    const after = run.filter((x) => x.t >= 80);
    // Settled before the change.
    expect(Math.abs(before[before.length - 1].gap! - targetGapM(from, before[before.length - 1].v))).toBeLessThan(2);
    // No step in the requested acceleration at the change, and only a gentle rate of change afterwards.
    expect(Math.abs(after[1].cmd.targetAccel! - before[before.length - 1].cmd.targetAccel!)).toBeLessThan(1e-3);
    let jerk = 0;
    for (let i = 1; i < after.length; i++) jerk = Math.max(jerk, Math.abs(after[i].cmd.targetAccel! - after[i - 1].cmd.targetAccel!) / FIXED_DT);
    expect(jerk).toBeLessThan(0.5);
    expect(Math.max(...after.map((x) => Math.abs(x.accel)))).toBeLessThan(0.8);
    expect(after.some((x) => x.cmd.brake > 0)).toBe(false);
    // And it ends at the new target.
    const end = run[run.length - 1];
    expect(Math.abs(end.gap! - targetGapM(to, end.v))).toBeLessThan(2);
  }, 60_000);

  it.each([...PRESET_POLICIES, { kind: 'distance', distanceM: 20 } as GapPolicy, { kind: 'distance', distanceM: 80 } as GapPolicy])(
    'a close, slower cut-in is handled at every setting: no contact, then the gap reopens to the setting (%o)',
    (p) => {
      // Following at 100 km/h; at 60 s a car at 75 km/h moves in 12 m ahead and the original lead is gone.
      const run = drive(lexus, 110, p, { gapM: 200, kmh: 100 }, (t, _c, l, ego) => {
        if (Math.abs(t - 60) < FIXED_DT / 2) {
          l.x = ego.x + 12 + 4.6;
          l.v = kmhToMs(75);
        }
      });
      const after = run.filter((x) => x.t >= 60);
      expect(Math.min(...after.map((x) => x.gap!))).toBeGreaterThan(STANDSTILL_GAP_M - 0.5);
      // Collision avoidance brakes when needed, within the car's brakes.
      expect(after.some((x) => x.cmd.brake > 0)).toBe(true);
      const end = run[run.length - 1];
      expect(Math.abs(msToKmh(end.v) - 75)).toBeLessThan(1.5);
      expect(Math.abs(end.gap! - targetGapM(p, end.v))).toBeLessThan(3);
    },
    60_000,
  );

  it.each([...PRESET_POLICIES, { kind: 'distance', distanceM: 40 } as GapPolicy])('lead loss: back to full throttle without braking (%o)', (p) => {
    const run = drive(skoda, 100, p, { gapM: 250, kmh: 80 }, (t, _c, l) => {
      if (t >= 80) l.present = false;
    });
    const after = run.filter((x) => x.t >= 80);
    const full = after.findIndex((x) => x.cmd.throttle === 1);
    expect(full).toBeGreaterThan(0);
    expect(after[full].t - 80).toBeLessThan(2);
    expect(after.slice(0, full + 1).some((x) => x.cmd.brake > 0)).toBe(false);
  }, 60_000);
});

/** Live Drive sessions in seeded traffic (the same runs as the app's Traffic selector). */
function session(spec: VehicleSpec, mode: 'cut-in' | 'stuck', seed: number, gap?: GapPolicy) {
  const loop = new LiveDriveLoop(sim(spec), 'auto', { trafficMode: mode, seed, gap });
  loop.engage();
  return loop;
}

describe('very short custom time gaps (0–0.5 s) run safely', () => {
  const SHORT: GapPolicy[] = [0, 0.01, 0.25, 0.49].map((t) => ({ kind: 'time', timeGapS: t }));
  const finite = (loop: LiveDriveLoop) => {
    const st = loop.sim.state;
    const view = loop.autoDriveView();
    return [st.speed, st.distance, st.accelFiltered, st.engineRpm, loop.applied.throttle, loop.applied.brake, view.gap.targetM, view.gap.selectedM].every(Number.isFinite);
  };

  it.each(['stuck', 'cut-in'] as const)('%s traffic: 90 s of Auto Drive at 0, 0.01, 0.25 and 0.49 s without an error or a non-finite value', (mode) => {
    for (const p of SHORT) {
      const loop = session(lexus, mode, 3, p);
      let minGap = Infinity;
      for (let i = 0; i < steps(90); i++) {
        loop.step(IDLE);
        if (i % 50 === 0) {
          expect(finite(loop)).toBe(true);
          const lead = loop.trafficView().lead;
          if (lead) minGap = Math.min(minGap, lead.gapM);
        }
      }
      expect(finite(loop)).toBe(true);
      expect(loop.automated).toBe(true);
      // The standstill gap still holds as the floor: no planned following inside it.
      expect(minGap).toBeGreaterThan(0);
    }
  }, 120_000);

  it('a 0 s gap follows at the standstill distance; switching 2.0 s → 0 s → 2.0 s mid-follow blends without a jump', () => {
    const run = drive(lexus, 140, SIM_DEFAULT_POLICY, { gapM: 120, kmh: 80 }, (t, c, _l, ego) => {
      if (Math.abs(t - 40) < FIXED_DT / 2) c.setGapPolicy({ kind: 'time', timeGapS: 0 }, ego.speed);
      if (Math.abs(t - 100) < FIXED_DT / 2) c.setGapPolicy(SIM_DEFAULT_POLICY, ego.speed);
    });
    for (const r of run) {
      expect(Number.isFinite(r.v) && Number.isFinite(r.accel) && Number.isFinite(r.cmd.throttle) && Number.isFinite(r.cmd.brake)).toBe(true);
      expect(r.gap!).toBeGreaterThan(0);
    }
    const at = (t: number) => run[Math.round(t / FIXED_DT)];
    // Near the standstill gap at 80 km/h (still easing in after the blend).
    expect(Math.abs(at(99).gap! - STANDSTILL_GAP_M)).toBeLessThan(2.5);
    // Back at 2.0 s: 5 m + 2 s × 80 km/h.
    expect(Math.abs(run[run.length - 1].gap! - targetGapM(SIM_DEFAULT_POLICY, run[run.length - 1].v))).toBeLessThan(3);
    // No step in the requested acceleration at either switch.
    for (const t of [40, 100]) {
      const a = at(t - FIXED_DT).cmd.targetAccel ?? 0;
      const b = at(t + FIXED_DT).cmd.targetAccel ?? 0;
      expect(Math.abs(b - a)).toBeLessThan(0.05);
    }
  }, 60_000);

  it('a 0 s gap behind a lead that brakes hard to a stop: finite throughout, stops behind it', () => {
    const run = drive(lexus, 40, { kind: 'time', timeGapS: 0 }, { gapM: 30, kmh: 60 }, (t, _c, l) => {
      if (t > 20) l.v = Math.max(0, l.v - 6 * FIXED_DT);
    });
    for (const r of run) expect(Number.isFinite(r.v) && Number.isFinite(r.cmd.brake)).toBe(true);
    expect(run[run.length - 1].v).toBeLessThan(0.1);
  }, 60_000);
});

describe('ACC gap settings in reproducible traffic runs', () => {
  it('Cut-in test (Lexus, seed 1): the four presets follow the same 80 km/h lead at distinct, ordered gaps', () => {
    const gaps = PRESET_POLICIES.map((p) => {
      const loop = session(lexus, 'cut-in', 1, p);
      // The scenario declares the follow established (lead followed for 2.5 s at matched speed) and starts the cut-in.
      for (let i = 0; i < steps(150) && loop.trafficView().phase === 'approach'; i++) loop.step(IDLE);
      const lead = loop.trafficView().lead!;
      expect(loop.trafficView().phase).toBe('cut-in');
      expect(Math.abs(lead.gapM - targetGapM(p, loop.sim.state.speed))).toBeLessThan(2);
      return lead.gapM;
    });
    for (let i = 1; i < gaps.length; i++) expect(gaps[i] - gaps[i - 1]).toBeGreaterThan(8);
  }, 60_000);

  it.each([
    ['3 bars (2.0 s)', PRESET_POLICIES[2]],
    ['4 bars (2.5 s)', PRESET_POLICIES[3]],
    ['custom 3.2 s', { kind: 'time', timeGapS: 3.2 } as GapPolicy],
    ['custom 70 m', { kind: 'distance', distanceM: 70 } as GapPolicy],
  ] as [string, GapPolicy][])('Cut-in test runs to completion: cut-in, follow, lead loss and back to full throttle (%s)', (_, p) => {
    const loop = session(lexus, 'cut-in', 1, p);
    let minGap = Infinity;
    let fullAfterClear = false;
    for (let i = 0; i < steps(150) && !fullAfterClear; i++) {
      loop.step(IDLE);
      const t = loop.trafficView();
      if (t.lead) minGap = Math.min(minGap, t.lead.gapM);
      if (t.phase === 'done' && loop.autoDriveView().throttle === 1) fullAfterClear = true;
    }
    expect(fullAfterClear).toBe(true);
    expect(minGap).toBeGreaterThan(8);
    expect(loop.trafficView().contact).toBe(false);
  }, 60_000);

  it.each([
    ...GAP_PRESETS.map((g, i) => [`${g.bars} bar(s)`, PRESET_POLICIES[i], STANDSTILL_GAP_M] as [string, GapPolicy, number]),
    ['custom 30 m', { kind: 'distance', distanceM: 30 } as GapPolicy, 30],
  ])('stop-and-go (Stuck, Škoda, seed 3): stops at the setting’s standstill gap and never touches (%s)', (_, p, stopGap) => {
    const loop = session(skoda, 'stuck', 3, p);
    let minGap = Infinity;
    let was = true;
    const stops: number[] = [];
    let cutInRecently = 0;
    for (let i = 0; i < steps(120); i++) {
      loop.step(IDLE);
      const lead = loop.trafficView().lead;
      if (lead) minGap = Math.min(minGap, lead.gapM);
      if (lead?.cutIn) cutInRecently = loop.time;
      const stopped = loop.sim.state.speed === 0;
      // Stops after following the same lead (not right after a car cut in close ahead).
      if (stopped && !was && lead && loop.time - cutInRecently > 10) stops.push(lead.gapM);
      was = stopped;
    }
    expect(stops.length).toBeGreaterThan(0);
    for (const g of stops) expect(Math.abs(g - stopGap)).toBeLessThan(1);
    expect(minGap).toBeGreaterThan(STANDSTILL_GAP_M - 0.5);
  }, 60_000);

  it('changing the gap while closing on the lead in traffic blends in (Cut-in test, 1 bar → 4 bars at 25 s)', () => {
    const loop = session(lexus, 'cut-in', 1, PRESET_POLICIES[0]);
    for (let i = 0; i < steps(25); i++) loop.step(IDLE);
    const before = loop.autoDriveView();
    expect(before.mode).toBe('braking'); // still shedding the closing speed of the approach
    loop.setGapPolicy(PRESET_POLICIES[3]);
    expect(loop.autoDriveView().gap.blending).toBe(true);
    // The target in force is continuous; the selected target is already the new one.
    expect(Math.abs(loop.autoDriveView().gap.targetM - before.gap.targetM)).toBeLessThan(0.05);
    expect(loop.autoDriveView().gap.selectedM).toBeCloseTo(targetGapM(PRESET_POLICIES[3], loop.sim.state.speed), 6);
    // Over the next 2.5 s (until the approach ends) the request moves gradually, never in a step,
    // and the car brakes no harder than a normal approach plan allows.
    let worst = 0;
    let prev = before.targetAccel!;
    let peakDecel = 0;
    for (let i = 0; i < steps(2.5); i++) {
      loop.step(IDLE);
      const a = loop.autoDriveView().targetAccel!;
      worst = Math.max(worst, Math.abs(a - prev) / FIXED_DT);
      prev = a;
      peakDecel = Math.max(peakDecel, -loop.sim.state.accelFiltered);
    }
    expect(worst).toBeLessThan(2); // m/s³: gradual (a comfortable jerk), never a step
    expect(peakDecel).toBeLessThan(AUTO_DRIVE_DEFAULTS.planDecel + 0.3);
    // (Settling at the new gap after a change is covered with a steady lead above; here the scripted cut-in
    // starts as soon as the follow is established.)
  }, 60_000);

  it('the brake still cancels Auto Drive at once with a custom gap', () => {
    const loop = session(lexus, 'cut-in', 1, { kind: 'distance', distanceM: 45 });
    for (let i = 0; i < steps(30); i++) loop.step(IDLE);
    expect(loop.autoDriveView().mode).not.toBe('off');
    loop.step({ throttle: 0, brake: 0.1 });
    expect(loop.autoDriveEngaged).toBe(false);
    expect(loop.autoDriveView().lastDisengage?.reason).toBe('brake');
  }, 60_000);

  it('conventional cruise ignores the gap setting (no lead following): identical runs', () => {
    const trace = (gap?: GapPolicy) => {
      const loop = new LiveDriveLoop(sim(lexus), 'auto', { trafficMode: 'cut-in', seed: 1, gap });
      for (let i = 0; i < steps(60) && msToKmh(loop.sim.state.speed) < 90; i++) loop.step({ throttle: 0.8, brake: 0 });
      loop.cruiseSet();
      const out: number[] = [];
      for (let i = 0; i < steps(30); i++) {
        loop.step(IDLE);
        if (i % 100 === 0) out.push(loop.sim.state.speed, loop.applied.throttle);
      }
      return out;
    };
    const base = trace();
    expect(trace({ kind: 'time', timeGapS: 1 })).toEqual(base);
    expect(trace({ kind: 'distance', distanceM: 200 })).toEqual(base);
  }, 60_000);
});
