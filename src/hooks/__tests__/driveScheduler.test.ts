import { describe, expect, it } from 'vitest';
import { LiveDriveLoop } from '../../assist/liveDrive';
import { defaultRoad } from '../../assist/road';
import { lexusIs200t2016Tw } from '../../data/vehicles';
import { FIXED_DT } from '../../physics/constants';
import type { DriverInput } from '../../physics/types';
import { buildSimVehicle } from '../../tuning/buildSimVehicle';
import { DriveScheduler } from '../driveScheduler';
import { SimClock } from '../simClock';

const vehicle = buildSimVehicle(lexusIs200t2016Tw);
/** Two minutes in the background: 120,000 owed steps, caught up in 24 bounded chunks of 5,000. */
const BACKLOG_MS = 120_000;

/**
 * A Live Drive session on a controllable wall clock: `at(t)` moves wall time to t ms; `work(steps)` is one
 * wake-up that runs at most `steps` owed steps (a bounded chunk, as a time budget would on a real device).
 */
function session(assist: 'cruise' | 'auto') {
  let now = 0;
  const loop = new LiveDriveLoop(vehicle, 'auto', { trafficMode: assist === 'auto' ? 'heavy' : 'off', seed: 42, road: defaultRoad() });
  const clock = new SimClock({ stepS: FIXED_DT, maxOwedS: 30 * 60 });
  const scheduler = new DriveScheduler(clock, (input) => loop.step(input), FIXED_DT, (input) => loop.setDriverInput(input));
  const clockNow = () => now;
  clock.accrue(0);
  const s = {
    loop,
    clock,
    scheduler,
    at(t: number) {
      now = Math.max(now, t);
    },
    work(maxSteps = 5000) {
      return scheduler.work(clockNow, Infinity, maxSteps);
    },
    input(input: DriverInput) {
      scheduler.input(now, input);
      loop.setDriverInput(input);
    },
    command(run: () => void) {
      return scheduler.command(now, run, clockNow);
    },
    /** Foreground driving: a frame every 16 ms until t. */
    frames(until: number) {
      while (now < until) {
        now = Math.min(until, now + 16);
        s.work();
      }
    },
    drainAll() {
      for (let i = 0; i < 100_000 && s.work().more; i++);
    },
  };
  return s;
}

/** Reach ~100 km/h with full throttle, then hand over to cruise (or Auto Drive). */
function warmUp(s: ReturnType<typeof session>, assist: 'cruise' | 'auto') {
  s.input({ throttle: 1, brake: 0 });
  s.frames(9000);
  s.input({ throttle: 0, brake: 0 });
  s.frames(9200);
  if (assist === 'cruise') expect(s.command(() => s.loop.cruiseSet())).toBe(true);
  else expect(s.command(() => s.loop.engage())).toBe(true);
  s.frames(12_000);
}

describe('Live Drive input after a background backlog (logical time)', { timeout: 60_000 }, () => {
  for (const assist of ['cruise', 'auto'] as const) {
    it(`applies a throttle pressed just after resume at its own time, not to the 120 s owed before it (${assist === 'cruise' ? 'cruise' : 'Auto Drive'} active)`, () => {
      const hidden = 12_000;
      const resume = hidden + BACKLOG_MS;
      const press = resume + 10;
      const end = resume + 3000;

      // Backgrounded: the page is hidden (inputs released) and gets no time until it comes back.
      const bg = session(assist);
      warmUp(bg, assist);
      bg.input({ throttle: 0, brake: 0 });
      bg.at(resume);
      expect(bg.work().more).toBe(true); // one bounded chunk, most of the 120 s still owed
      expect(bg.clock.pendingSteps).toBeGreaterThan(100_000);
      bg.at(press);
      bg.input({ throttle: 1, brake: 0 }); // pressed before the continuation runs
      bg.drainAll();
      bg.frames(end);

      // Neutral reference: the same events applied with no backlog (every millisecond simulated as it happens).
      const ref = session(assist);
      warmUp(ref, assist);
      ref.input({ throttle: 0, brake: 0 });
      ref.at(press);
      ref.drainAll();
      ref.input({ throttle: 1, brake: 0 });
      ref.frames(end);

      expect(bg.loop.time).toBeCloseTo(ref.loop.time, 9);
      expect(bg.loop.sim.state.distance).toBeCloseTo(ref.loop.sim.state.distance, 6);
      expect(bg.loop.sim.state.speed).toBeCloseTo(ref.loop.sim.state.speed, 9);
      expect(bg.loop.cruise.state).toBe(ref.loop.cruise.state);
      expect(bg.loop.autoDriveEngaged).toBe(ref.loop.autoDriveEngaged);
      // Elapsed time counted exactly once: simulated time plus the sub-step remainder still owed equals the wall time.
      expect(bg.clock.accruedS).toBeCloseTo(end / 1000, 9);
      expect(bg.loop.time + bg.clock.owedS).toBeCloseTo(bg.clock.accruedS, 6);
      expect(bg.clock.owedS).toBeLessThan(FIXED_DT);
      expect(bg.clock.droppedS + bg.clock.discardedS).toBe(0);
      // The old behaviour (live input re-read for the backlog) would have driven ~120 s at full throttle.
      expect(bg.loop.sim.state.distance).toBeLessThan(ref.loop.sim.state.distance + 1);
    });
  }

  it('a brake pressed just after resume cancels cruise at its logical time, after the owed 120 s of cruising', () => {
    const resume = 12_000 + BACKLOG_MS;
    const bg = session('cruise');
    warmUp(bg, 'cruise');
    bg.input({ throttle: 0, brake: 0 });
    bg.at(resume);
    bg.work();
    bg.at(resume + 10);
    bg.input({ throttle: 0, brake: 0.6 });
    // The live loop is still minutes behind: cruise must not drop out of the owed time.
    expect(bg.loop.cruise.state).toBe('cruise');
    bg.drainAll();
    bg.frames(resume + 50);
    expect(bg.loop.cruise.state).not.toBe('cruise');

    const ref = session('cruise');
    warmUp(ref, 'cruise');
    ref.input({ throttle: 0, brake: 0 });
    ref.at(resume + 10);
    ref.drainAll();
    ref.input({ throttle: 0, brake: 0.6 });
    ref.drainAll();
    ref.frames(resume + 500);
    bg.frames(resume + 500);
    expect(bg.loop.sim.state.distance).toBeCloseTo(ref.loop.sim.state.distance, 6);
    // ~120 s at the set speed was covered before the brake.
    expect(bg.loop.sim.state.distance).toBeGreaterThan(3_000);
  });

  it('queues a paddle shift made during catch-up and runs it at its logical time', () => {
    const resume = 12_000 + BACKLOG_MS;
    const bg = session('cruise');
    warmUp(bg, 'cruise');
    bg.at(resume);
    bg.work();
    bg.at(resume + 10);
    let result: boolean | null = null;
    expect(bg.command(() => { result = bg.loop.sim.requestShift(-1).ok; })).toBe(false); // queued
    expect(result).toBeNull();
    bg.drainAll();
    expect(result).toBe(true);
    const ref = session('cruise');
    warmUp(ref, 'cruise');
    ref.at(resume + 10);
    ref.drainAll();
    expect(ref.command(() => ref.loop.sim.requestShift(-1))).toBe(true);
    bg.frames(resume + 1000);
    ref.frames(resume + 1000);
    expect(bg.loop.sim.state.gear).toBe(ref.loop.sim.state.gear);
    expect(bg.loop.sim.state.distance).toBeCloseTo(ref.loop.sim.state.distance, 6);
  });

  it('a brake tap shorter than one step still reaches the loop', () => {
    const s = session('cruise');
    warmUp(s, 'cruise');
    s.at(13_000.2);
    s.input({ throttle: 0, brake: 0.8 });
    s.at(13_000.5);
    s.input({ throttle: 0, brake: 0 });
    s.at(13_020);
    s.work();
    expect(s.loop.cruise.state).not.toBe('cruise');
  });

  it('reset and a new car start a new timeline: owed time is dropped, not replayed into it', () => {
    const s = session('cruise');
    warmUp(s, 'cruise');
    s.at(12_000 + BACKLOG_MS);
    s.work();
    const owed = s.clock.owedS;
    s.scheduler.restart(12_000 + BACKLOG_MS, { throttle: 0, brake: 0 });
    expect(s.clock.owedS).toBe(0);
    expect(s.clock.discardedS).toBeCloseTo(owed, 6);
    expect(s.work().more).toBe(false);
  });
});
