/**
 * Cluster switching motion, independent of the display's refresh rate.
 *
 * The cluster's position is a continuous number in layout units (2.4 = 40 %
 * of the way from layout 2 to layout 3; layouts repeat every `count`). While
 * a finger drags, the position follows the finger. On release (or a button
 * or dot press) it settles on an integer target with a critically damped
 * spring evaluated in closed form at the browser's animation timestamp:
 *
 *   x(t) = target + (x0 + (v0 + ω·x0)·t)·e^(−ω·t)
 *
 * so the motion's duration and shape depend only on elapsed time — 60, 120
 * or 144 Hz, irregular intervals or dropped frames all show the same curve
 * sampled at different instants. A new drag or press interrupts at the
 * position and velocity of that instant (no snap); quick repeated swipes
 * step the target one layout further each time; a drag back reverses.
 */
/** rad/s. 13 (was 16): a slightly longer, calmer change between layouts (about 0.7 s to settle, ~0.37 s for 95 % of the way). */
export const SPRING_OMEGA = 13;
/** Drag distance for one layout, as a fraction of the cluster's width. */
export const DRAG_SPAN = 0.55;
/** Dragged this far from where the finger took hold (layouts), or flicked this fast (layouts/s), it moves on. */
export const COMMIT_DISTANCE = 0.18;
export const COMMIT_VELOCITY = 1.1;
/** Velocity estimate window, ms. */
const VELOCITY_WINDOW_MS = 90;
/** Settled when this close and this slow (layouts, layouts/s). */
const SETTLE_POS = 5e-4;
const SETTLE_VEL = 5e-3;
/** At most this far between position and target (rapid presses do not queue a long trip). */
const MAX_LEAD = 2;

export type MotionPhase = 'idle' | 'drag' | 'spring';

export interface MotionState {
  phase: MotionPhase;
  /** Integer target layout (unbounded; display index = mod count). */
  target: number;
  /** Spring origin: position offset from target and velocity at time t0 (ms). */
  x0: number;
  v0: number;
  t0: number;
  /** Drag: position at the start, pointer x at the start and the drag's base target. */
  dragFrom: number;
  dragX: number;
  dragBase: number;
  dragWidth: number;
  /** Recent drag samples for the release velocity. */
  samples: { t: number; pos: number }[];
  /** Last drag position (layouts). */
  dragPos: number;
}

export function createMotion(index: number): MotionState {
  return { phase: 'idle', target: index, x0: 0, v0: 0, t0: 0, dragFrom: index, dragX: 0, dragBase: index, dragWidth: 1, samples: [], dragPos: index };
}

export const mod = (i: number, n: number) => ((i % n) + n) % n;

/** Position and velocity at time `now` (ms). */
export function sample(m: MotionState, now: number): { pos: number; vel: number; settled: boolean } {
  if (m.phase === 'drag') return { pos: m.dragPos, vel: velocityOf(m), settled: false };
  if (m.phase === 'idle') return { pos: m.target, vel: 0, settled: true };
  const t = Math.max(0, (now - m.t0) / 1000);
  const w = SPRING_OMEGA;
  const b = m.v0 + w * m.x0;
  const e = Math.exp(-w * t);
  let x = (m.x0 + b * t) * e;
  let v = (m.v0 - w * b * t) * e;
  // A fast flick could carry a critically damped spring once past its target: hold it at the target instead.
  if (m.x0 !== 0 && Math.sign(x) !== Math.sign(m.x0)) {
    x = 0;
    v = 0;
  }
  const settled = Math.abs(x) < SETTLE_POS && Math.abs(v) < SETTLE_VEL;
  return { pos: settled ? m.target : m.target + x, vel: settled ? 0 : v, settled };
}

/** Make a settled spring idle (call when `sample` reports settled). */
export function settle(m: MotionState): MotionState {
  return { ...m, phase: 'idle', x0: 0, v0: 0 };
}

function springFrom(m: MotionState, now: number, pos: number, vel: number, target: number): MotionState {
  const clampedTarget = Math.max(pos - MAX_LEAD, Math.min(pos + MAX_LEAD, target));
  const t = Math.round(clampedTarget);
  return { ...m, phase: 'spring', target: t, x0: pos - t, v0: vel, t0: now, samples: [] };
}

/** Pointer down and moving sideways: start dragging from wherever the cluster is at that instant. */
export function beginDrag(m: MotionState, now: number, pointerX: number, width: number): MotionState {
  const { pos } = sample(m, now);
  return { ...m, phase: 'drag', dragFrom: pos, dragPos: pos, dragX: pointerX, dragBase: m.target, dragWidth: Math.max(1, width), samples: [{ t: now, pos }] };
}

export function dragTo(m: MotionState, now: number, pointerX: number): MotionState {
  if (m.phase !== 'drag') return m;
  // Dragging left (negative dx) moves on to the next layout.
  const pos = m.dragFrom - (pointerX - m.dragX) / (DRAG_SPAN * m.dragWidth);
  const samples = [...m.samples.filter((s) => now - s.t <= VELOCITY_WINDOW_MS), { t: now, pos }];
  return { ...m, dragPos: pos, samples };
}

function velocityOf(m: MotionState): number {
  const s = m.samples;
  if (s.length < 2) return 0;
  const a = s[0];
  const b = s[s.length - 1];
  // At least 30 ms: pointer samples can arrive a millisecond apart, and a few pixels then are not a flick.
  const dt = Math.max(0.03, (b.t - a.t) / 1000);
  return (b.pos - a.pos) / dt;
}

/**
 * Released: one layout on (or back) from where the cluster was heading
 * (`dragBase`) when the finger moved it far or fast enough in that direction;
 * otherwise it carries on to that target. Distance is measured from where the
 * finger took hold, so a short touch during a moving transition never adds a
 * step, a second quick swipe adds one, and a drag back reverses. `cancelled`
 * (lost pointer, focus loss) never commits a change.
 */
export function release(m: MotionState, now: number, cancelled = false): MotionState {
  if (m.phase !== 'drag') return m;
  const recent = m.samples.filter((s) => now - s.t <= VELOCITY_WINDOW_MS);
  const vel = cancelled ? 0 : velocityOf({ ...m, samples: recent });
  const pos = m.dragPos;
  const moved = pos - m.dragFrom;
  let target = m.dragBase;
  if (!cancelled) {
    if (moved > COMMIT_DISTANCE || vel > COMMIT_VELOCITY) target = m.dragBase + 1;
    else if (moved < -COMMIT_DISTANCE || vel < -COMMIT_VELOCITY) target = m.dragBase - 1;
    // A flick against the drag's own direction (a change of mind at the end) keeps the previous target.
    if ((vel > COMMIT_VELOCITY && moved < -COMMIT_DISTANCE) || (vel < -COMMIT_VELOCITY && moved > COMMIT_DISTANCE)) target = m.dragBase;
  }
  return springFrom(m, now, pos, vel, target);
}

/** Step by ±1 (buttons, keys): from the current target, keeping the current motion's position and velocity. */
export function step(m: MotionState, now: number, dir: 1 | -1): MotionState {
  const { pos, vel } = sample(m, now);
  return springFrom(m, now, pos, vel, m.target + dir);
}

/** Go to a display index by the shorter way round. */
export function goTo(m: MotionState, now: number, index: number, count: number): MotionState {
  const { pos, vel } = sample(m, now);
  let d = mod(index - mod(m.target, count), count);
  if (d > count / 2) d -= count;
  return springFrom(m, now, pos, vel, m.target + d);
}

/** Reduced motion: change at once (no travel); returns the new state settled on the target. */
export function jump(m: MotionState, target: number): MotionState {
  return { ...m, phase: 'idle', target, x0: 0, v0: 0, samples: [] };
}
