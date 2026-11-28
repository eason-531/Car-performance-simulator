import { describe, expect, it } from 'vitest';
import { lexus, sim } from '../../test-helpers';
import { LiveDriveLoop } from '../../assist/liveDrive';
import { FIXED_DT } from '../../physics/constants';
import { kmhToMs } from '../../physics/units';
import { SimClock } from '../simClock';

/** A fake monotonic clock that advances by `costMs` per call (as if work took time). */
function fakeNow(startMs = 0) {
  let t = startMs;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('SimClock (wall time → fixed steps)', () => {
  it('counts each stretch of wall time exactly once, however many wake-ups observe it', () => {
    const c = new SimClock({ stepS: 0.001, maxOwedS: 3600 });
    const clk = fakeNow(1000);
    let steps = 0;
    c.accrue(clk.now());
    clk.advance(500);
    // Frame, background timer, visibility and focus events all wake up at the same moment.
    for (let i = 0; i < 4; i++) {
      c.accrue(clk.now());
      c.drain(() => steps++, 1e9, clk.now);
    }
    expect(steps).toBe(500);
    clk.advance(250);
    c.accrue(clk.now());
    c.accrue(clk.now());
    c.drain(() => steps++, 1e9, clk.now);
    expect(steps).toBe(750);
    expect(c.accruedS).toBeCloseTo(0.75, 9);
  });

  it('catches up in bounded chunks and keeps the remainder for later tasks', () => {
    const c = new SimClock({ stepS: 0.001, maxOwedS: 3600, chunkSteps: 100 });
    let t = 0;
    const now = () => t;
    c.accrue(0);
    t = 600_000; // 10 minutes away
    c.accrue(t);
    expect(c.pendingSteps).toBe(600_000);
    // Each step "costs" 0.01 ms; a 25 ms budget runs about 2,500 steps per task.
    const work = () => c.drain(() => (t += 0.01), 25, now);
    const first = work();
    expect(first.more).toBe(true);
    expect(first.steps).toBeGreaterThanOrEqual(2500);
    expect(first.steps).toBeLessThan(2700);
    let total = first.steps;
    let tasks = 1;
    // Freeze the wall clock for accounting: tasks only drain what is owed.
    while (c.pendingSteps > 0) {
      total += c.drain(() => {}, 1e9, () => 0).steps;
      tasks++;
    }
    expect(total).toBe(600_000);
    expect(tasks).toBeGreaterThan(1);
  });

  it('drops owed time beyond the cap and reports it', () => {
    const c = new SimClock({ stepS: 0.001, maxOwedS: 60 });
    c.accrue(0);
    c.accrue(5 * 60_000);
    expect(c.pendingSteps).toBe(60_000);
    expect(c.droppedS).toBeCloseTo(240, 6);
  });

  it('never goes backwards on a non-monotonic timestamp', () => {
    const c = new SimClock({ stepS: 0.001, maxOwedS: 60 });
    c.accrue(1000);
    c.accrue(900);
    expect(c.owedS).toBe(0);
    c.accrue(1100);
    expect(c.pendingSteps).toBe(200);
  });

  it('matches an uninterrupted run: a 10-minute coast from 200 km/h drained in chunks equals the same steps run at once', () => {
    const mk = () => {
      const loop = new LiveDriveLoop(sim(lexus), 'auto');
      // Put the car at 200 km/h in 8th (the state a foreground drive would reach), feet off.
      for (let i = 0; i < 40_000 && loop.sim.state.speed < kmhToMs(200); i++) loop.step({ throttle: 1, brake: 0 });
      return loop;
    };
    const fg = mk();
    const bg = mk();
    const steps = Math.round(600 / FIXED_DT);
    for (let i = 0; i < steps; i++) fg.step({ throttle: 0, brake: 0 });
    const c = new SimClock({ stepS: FIXED_DT, maxOwedS: 1800 });
    let wall = 0;
    c.accrue(wall);
    // Hidden tab: throttled wake-ups once a minute, each draining at most 25 ms of "work".
    for (let minute = 0; minute < 10; minute++) {
      wall += 60_000;
      c.accrue(wall);
      let cost = 0;
      while (c.pendingSteps > 0) {
        cost = 0;
        c.drain(() => {
          bg.step({ throttle: 0, brake: 0 });
          cost += 0.005;
        }, 25, () => cost);
      }
    }
    expect(bg.time).toBeCloseTo(fg.time, 9);
    expect(bg.sim.state.speed).toBe(fg.sim.state.speed);
    expect(bg.sim.state.distance).toBe(fg.sim.state.distance);
    expect(bg.timer.view.elapsedS).toBe(fg.timer.view.elapsedS);
  }, 60_000);
});
