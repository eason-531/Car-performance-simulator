import { describe, expect, it } from 'vitest';
import { COMMIT_DISTANCE, DRAG_SPAN, SPRING_OMEGA, beginDrag, createMotion, dragTo, goTo, release, sample, settle, step, type MotionState } from '../motion';

/** Deterministic pseudo-random numbers (frame jitter and drops). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Browser frames at a nominal rate with timing jitter (±jitter of the
 * interval) and dropped frames (probability `drop`): the timestamps an
 * animation would see. Returns the cluster position at each frame until it settles.
 */
function playFrames(m0: MotionState, start: number, hz: number, jitter: number, drop: number, seed: number) {
  const r = rng(seed);
  const interval = 1000 / hz;
  let m = m0;
  let t = start;
  const out: { t: number; pos: number }[] = [];
  for (let i = 0; i < 2000; i++) {
    t += interval * (1 + jitter * (2 * r() - 1));
    if (r() < drop) continue; // a dropped frame: nothing is drawn
    const s = sample(m, t);
    out.push({ t, pos: s.pos });
    if (s.settled) {
      m = settle(m);
      break;
    }
  }
  return { frames: out, end: m };
}

const RATES = [60, 120, 144];

describe('cluster motion: time-based, refresh-rate independent', () => {
  it.each(RATES)('a button press settles on the next layout in the same time at %i Hz, with jitter and dropped frames', (hz) => {
    const start = 1000;
    const m = step(createMotion(2), start, 1);
    const reference = playFrames(m, start, 1000, 0, 0, 1); // 1 kHz: effectively continuous
    for (const [jitter, drop, seed] of [
      [0, 0, 1],
      [0.35, 0, 2],
      [0.35, 0.2, 3],
    ] as const) {
      const run = playFrames(m, start, hz, jitter, drop, seed);
      const last = run.frames[run.frames.length - 1];
      expect(last.pos).toBe(3);
      expect(run.end.phase).toBe('idle');
      // Duration set by elapsed time: within one (possibly dropped-and-jittered) frame of the continuous reference.
      const settleMs = last.t - start;
      const refMs = reference.frames[reference.frames.length - 1].t - start;
      expect(Math.abs(settleMs - refMs)).toBeLessThan((2.5 * 1000) / hz);
      expect(settleMs).toBeGreaterThan(400);
      expect(settleMs).toBeLessThan(900);
      // Every drawn frame lies on the same curve: monotonic towards the target, never past it, no jumps
      // bigger than the curve's own travel over that frame's elapsed time.
      let prev = { t: start, pos: 2 };
      for (const f of run.frames) {
        expect(f.pos).toBeGreaterThanOrEqual(prev.pos - 1e-12);
        expect(f.pos).toBeLessThanOrEqual(3);
        expect(f.pos - prev.pos).toBeLessThanOrEqual(sample(m, f.t).pos - sample(m, prev.t).pos + 1e-12);
        prev = f;
      }
    }
  });

  it('the same instant gives the same position at every refresh rate (closed-form curve)', () => {
    const m = step(createMotion(0), 0, 1);
    for (const t of [16.7, 50, 133.3, 250, 400]) {
      const a = sample(m, t).pos;
      expect(sample(m, t).pos).toBe(a);
      // Matches x(t) = target + (x0 + (v0 + ωx0)t)e^(−ωt) with x0 = −1, v0 = 0.
      const s = t / 1000;
      expect(a).toBeCloseTo(1 + (-1 - SPRING_OMEGA * s) * Math.exp(-SPRING_OMEGA * s), 12);
    }
  });

  it('a drag follows the finger; a short drag springs back, a longer one or a flick moves on one layout', () => {
    const W = 800;
    let m = beginDrag(createMotion(1), 0, 600, W);
    m = dragTo(m, 50, 560); // 40 px left
    expect(sample(m, 50).pos).toBeCloseTo(1 + 40 / (DRAG_SPAN * W), 12);
    expect(release(m, 400).target).toBe(1); // slow and short: back
    m = beginDrag(createMotion(1), 0, 600, W);
    m = dragTo(m, 200, 600 - (COMMIT_DISTANCE + 0.05) * DRAG_SPAN * W);
    expect(release(m, 500).target).toBe(2); // past the commit distance
    m = beginDrag(createMotion(1), 0, 600, W);
    m = dragTo(m, 30, 590);
    m = dragTo(m, 60, 560); // fast flick: 40 px in 60 ms
    expect(release(m, 65).target).toBe(2);
    m = beginDrag(createMotion(1), 0, 600, W);
    m = dragTo(m, 30, 640);
    m = dragTo(m, 60, 690); // flick right: previous layout
    expect(release(m, 65).target).toBe(0);
  });

  it('a new swipe interrupts a moving cluster where it is, without a snap, and rapid swipes step one layout each', () => {
    const W = 800;
    // First swipe: commit towards layout 3.
    let m = beginDrag(createMotion(2), 0, 600, W);
    m = dragTo(m, 40, 500);
    m = release(m, 60);
    expect(m.target).toBe(3);
    // 120 ms later, mid-motion, the finger lands again.
    const mid = sample(m, 180).pos;
    expect(mid).toBeGreaterThan(2);
    expect(mid).toBeLessThan(3);
    m = beginDrag(m, 180, 600, W);
    expect(sample(m, 180).pos).toBe(mid); // continuous at the interruption
    m = dragTo(m, 220, 520);
    m = release(m, 230);
    expect(m.target).toBe(4); // two quick swipes: two layouts on
    // Reversal: grab again and drag back the other way: returns to 3, from where it was.
    const at = sample(m, 300).pos;
    m = beginDrag(m, 300, 400, W);
    m = dragTo(m, 330, 440);
    m = dragTo(m, 350, 520);
    m = release(m, 355);
    expect(m.target).toBe(3);
    expect(sample(m, 355).pos).toBeCloseTo(at - 120 / (DRAG_SPAN * W), 9);
  });

  it('buttons pressed during a motion keep its position and velocity, and queue at most two layouts ahead', () => {
    let m = step(createMotion(0), 0, 1);
    const before = sample(m, 100);
    m = step(m, 100, 1);
    const after = sample(m, 100);
    expect(after.pos).toBeCloseTo(before.pos, 12);
    expect(after.vel).toBeCloseTo(before.vel, 12);
    expect(m.target).toBe(2);
    for (let i = 0; i < 5; i++) m = step(m, 100, 1);
    expect(m.target - sample(m, 100).pos).toBeLessThanOrEqual(2.5);
  });

  it('dots go the shorter way round the five layouts', () => {
    expect(goTo(createMotion(0), 0, 4, 5).target).toBe(-1);
    expect(goTo(createMotion(0), 0, 2, 5).target).toBe(2);
    expect(goTo(createMotion(7), 0, 1, 5).target).toBe(6);
  });

  it('a short touch-and-drag during a moving transition carries on to the same target', () => {
    let m = beginDrag(createMotion(0), 0, 600, 800);
    m = dragTo(m, 30, 300);
    m = release(m, 40); // heading for 1, still near 0.6
    expect(m.target).toBe(1);
    m = beginDrag(m, 41, 500, 800);
    m = dragTo(m, 60, 488); // a 12 px nudge
    m = release(m, 200);
    expect(m.target).toBe(1);
  });

  it('a cancelled drag (focus lost) never changes layout', () => {
    let m = beginDrag(createMotion(1), 0, 600, 800);
    m = dragTo(m, 40, 300);
    expect(release(m, 50, true).target).toBe(1);
  });
});
