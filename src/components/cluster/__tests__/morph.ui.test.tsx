// @vitest-environment jsdom
/**
 * Layout morph regression (the iPad report of December 3): with Reduce Motion off, every way of changing layout
 * (swipe, arrows, style dots) must draw intermediate geometry frame by frame (position, text size and place, scale
 * paths) and end on the selected layout; a swipe must move the cluster with the finger. With Reduce Motion on, the
 * change is instant and dimmed from its first commit, then brightens: no frame of the new layout at full opacity
 * first, a swipe fades like a press, and the page's reduced-motion CSS creates no transitions (a 1 ms transition on
 * every property made WebKit paint the cluster's text at its old size).
 *
 * The browser's animation clock is replaced by a stepped one, so each frame's committed DOM is observed.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cluster, FADE_FROM, FADE_MS, type ClusterData, type ScaleData } from '../Cluster';
import { LAYOUT_COUNT } from '../layouts';

const scale = (max: number, value: number, label: string): ScaleData => ({ min: 0, max, majorStep: max / 7, minorPerMajor: 4, value, format: (v) => String(Math.round(v)), ariaLabel: label, ariaValueText: String(value) });
function data(speedKmh = 0): ClusterData {
  return {
    color: '#3b82f6',
    speedKmh,
    speed: scale(280, speedKmh, 'Speed'),
    drive: { ...scale(7, 0.75, 'Engine speed'), text: '750 rpm' },
    aux: { ...scale(2, 0, 'Boost pressure'), min: -1, origin: 0, text: '−0.62 bar boost' },
    gear: { mode: 'D', value: '1', shifting: false },
    shift: { rpm: 750, shiftRpm: 6500 },
    lights: [{ id: 'tc', label: 'TC', on: false, tone: 'warning', title: 'Traction control' }],
    assist: { text: 'ASSIST OFF', tone: 'off' },
    set: { kmh: null, label: 'SET SPEED · km/h', active: false },
    acc: { lead: null, lat: 1, cars: [], selectedM: 5, targetM: 5, policy: '2.0 s · default', following: false, trafficOn: false, distanceM: 0 },
    telemetry: [{ label: 'Boost', value: '−0.62 bar' }],
  };
}

// ---- a stepped animation clock (performance.now and requestAnimationFrame) and a Reduce Motion switch
let now = 0;
let queue = new Map<number, FrameRequestCallback>();
let nextId = 0;
let reduce = false;
const mqlListeners = new Set<() => void>();
function frame(dt = 1000 / 60) {
  now += dt;
  const cbs = [...queue.values()];
  queue = new Map();
  act(() => {
    for (const cb of cbs) cb(now);
  });
}
const advance = (dt: number) => {
  now += dt;
};

beforeEach(() => {
  // Far from Date.now() and jsdom's event timestamps: pointer events fall back to this clock (see eventTime).
  now = 1e7;
  queue = new Map();
  reduce = false;
  mqlListeners.clear();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    queue.set(++nextId, cb);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queue.delete(id);
  });
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      return reduce && q.includes('prefers-reduced-motion: reduce');
    },
    media: q,
    addEventListener: (_: string, l: () => void) => mqlListeners.add(l),
    removeEventListener: (_: string, l: () => void) => mqlListeners.delete(l),
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(layout = 0) {
  const changes: number[] = [];
  const props = { layout, onLayoutChange: (i: number) => changes.push(i), gapSelector: () => null };
  const view = render(<Cluster data={data()} {...props} />);
  const rerender = (speed: number) => view.rerender(<Cluster data={data(speed)} {...props} />);
  return { changes, rerender };
}
const cluster = () => document.querySelector<HTMLElement>('.cluster')!;
const stage = () => document.querySelector<HTMLElement>('.cluster__stage')!;
const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const dot = (i: number) => button(`Cluster layout ${i + 1} of ${LAYOUT_COUNT}`);
const NEXT = 'Next cluster layout';
const PREV = 'Previous cluster layout';

/** What a frame shows: position, opacity, the speed readout's place and size, and the speed scale's track path. */
function snap() {
  const speed = document.querySelector('.cluster__speed')!;
  return {
    pos: Number(cluster().dataset.pos),
    target: Number(cluster().dataset.target),
    layout: Number(cluster().dataset.layout),
    opacity: stage().style.opacity === '' ? 1 : Number(stage().style.opacity),
    speedText: speed.textContent,
    geometry: [speed.getAttribute('x'), speed.getAttribute('y'), speed.getAttribute('font-size'), document.querySelector('.cluster__track')?.getAttribute('d')].join('|'),
  };
}
type Snap = ReturnType<typeof snap>;
/** Frames until the cluster rests on a whole layout (or `max` frames). */
function play(max = 240, dt = 1000 / 60): Snap[] {
  const out: Snap[] = [];
  for (let i = 0; i < max; i++) {
    frame(dt);
    const s = snap();
    out.push(s);
    if (queue.size === 0 && s.pos === Math.round(s.pos) && s.opacity === 1) break;
  }
  return out;
}
const fractional = (s: Snap) => Math.abs(s.pos - Math.round(s.pos)) > 1e-4;
const wrap = (i: number) => ((i % LAYOUT_COUNT) + LAYOUT_COUNT) % LAYOUT_COUNT;

/** A touch swipe with a frame drawn after each move; returns what the frames showed while the finger was down. */
function touchSwipe(dx: number, opts: { steps?: number; hold?: number } = {}) {
  const steps = opts.steps ?? 10;
  const x0 = 600;
  const during: Snap[] = [];
  fireEvent.pointerDown(stage(), { pointerId: 3, clientX: x0, clientY: 100, pointerType: 'touch', button: 0 });
  for (let k = 1; k <= steps; k++) {
    advance(16);
    fireEvent.pointerMove(stage(), { pointerId: 3, clientX: x0 + (dx * k) / steps, clientY: 100, pointerType: 'touch' });
    frame(0);
    during.push(snap());
  }
  for (let k = 0; k < (opts.hold ?? 0); k++) {
    advance(16);
    fireEvent.pointerMove(stage(), { pointerId: 3, clientX: x0 + dx, clientY: 100, pointerType: 'touch' });
    frame(0);
  }
  fireEvent.pointerUp(stage(), { pointerId: 3, clientX: x0 + dx, clientY: 100, pointerType: 'touch' });
  return during;
}

/** The transition's frames show intermediate geometry and end on `to`, selected and reported. */
function expectMorph(frames: Snap[], from: Snap, to: number, changes: number[]) {
  const end = frames[frames.length - 1];
  const moving = frames.filter(fractional);
  const between = new Set(moving.map((f) => f.geometry).filter((g) => g !== from.geometry && g !== end.geometry));
  // ~0.7 s of travel at 60 Hz: dozens of frames between the layouts, each drawn with its own geometry.
  expect(moving.length).toBeGreaterThanOrEqual(20);
  expect(between.size).toBeGreaterThanOrEqual(15);
  // Continuous: no frame jumps more than a fifth of a layout, and nothing dims.
  for (let i = 1; i < frames.length; i++) expect(Math.abs(frames[i].pos - frames[i - 1].pos)).toBeLessThan(0.2);
  expect(Math.min(...frames.map((f) => f.opacity))).toBe(1);
  // Final selected style: position, target, shown layout, the active dot and the saved choice.
  expect(end.pos).toBe(Math.round(end.pos));
  expect(wrap(end.pos)).toBe(to);
  expect(end.target).toBe(to);
  expect(end.layout).toBe(to);
  expect(dot(to).getAttribute('aria-current')).toBe('true');
  expect(changes.at(-1)).toBe(to);
}

describe('cluster morph with Reduce Motion off', () => {
  it('arrows: every adjacent pair forwards (adaptive cruise back to the first) and backwards morphs through intermediate geometry', () => {
    const { changes } = mount(0);
    expect(cluster().dataset.motion).toBe('full');
    for (const [label, dir] of [[NEXT, 1], [PREV, -1]] as const) {
      for (let k = 0; k < LAYOUT_COUNT; k++) {
        const from = snap();
        act(() => button(label).click());
        // The press starts the motion; it does not jump.
        expect(Math.abs(snap().pos - from.pos)).toBeLessThan(0.05);
        const to = wrap(from.target + dir);
        expectMorph(play(), from, to, changes);
      }
    }
  });

  it('style dots: each adjacent dot morphs, including the first dot from the adaptive cruise layout', () => {
    const { changes } = mount(0);
    for (const to of [1, 2, 3, 4, 0, 4, 3, 2, 1, 0]) {
      const from = snap();
      act(() => dot(to).click());
      expectMorph(play(), from, to, changes);
    }
  });

  it('swipe: the cluster follows the finger, and releasing completes the morph in both directions', () => {
    const { changes } = mount(0);
    for (const [dx, to] of [[-300, 1], [-300, 2], [-300, 3], [-300, 4], [-300, 0], [300, 4], [300, 3], [300, 2], [300, 1], [300, 0]] as const) {
      const from = snap();
      const during = touchSwipe(dx);
      // Following the finger: each move draws a new position, in the finger's direction, with new geometry.
      const travel = during.map((s) => s.pos - from.pos);
      expect(during.filter(fractional).length).toBeGreaterThanOrEqual(8);
      for (let i = 1; i < travel.length; i++) expect(travel[i] * -Math.sign(dx)).toBeGreaterThan(travel[i - 1] * -Math.sign(dx));
      expect(new Set(during.map((s) => s.geometry)).size).toBeGreaterThanOrEqual(8);
      expect(cluster().dataset.target).toBe(String(to));
      expectMorph([...during, ...play()], from, to, changes);
    }
  });

  it('reversing mid-transition (arrow, then the other arrow; swipe, then a swipe back) turns round without a jump', () => {
    const { changes } = mount(0);
    const from = snap();
    act(() => button(NEXT).click());
    const out = play(10);
    expect(out.at(-1)!.pos).toBeGreaterThan(0.3);
    act(() => button(PREV).click());
    const back = play();
    const all = [...out, ...back];
    for (let i = 1; i < all.length; i++) expect(Math.abs(all[i].pos - all[i - 1].pos)).toBeLessThan(0.2);
    expect(Math.max(...all.map((f) => f.pos))).toBeLessThan(1);
    expect(back.at(-1)!.pos).toBe(0);
    expect(back.at(-1)!.target).toBe(0);
    expect(changes.at(-1)).toBe(0);

    touchSwipe(-300);
    const mid = play(8);
    expect(mid.at(-1)!.pos).toBeGreaterThan(0.5);
    touchSwipe(300);
    const home = play();
    expect(home.filter(fractional).length).toBeGreaterThan(5);
    expect(home.at(-1)!.pos).toBe(0);
    expect(cluster().dataset.layout).toBe('0');
    expect(from.geometry).toBe(home.at(-1)!.geometry);
  });

  it('live readings change during the morph, and its timing is the same at 60 and 120 Hz', () => {
    const { rerender } = mount(0);
    act(() => button(NEXT).click());
    play(6);
    rerender(42);
    expect(fractional(snap())).toBe(true);
    expect(snap().speedText).toBe('42');
    play();
    // Refresh-rate independence: the position 200 ms after a press is the same at 60 and 120 Hz.
    const at200 = (hz: number) => {
      cleanup();
      mount(0);
      act(() => button(NEXT).click());
      const frames = play(Math.round(0.2 * hz), 1000 / hz);
      return frames.at(-1)!.pos;
    };
    expect(Math.abs(at200(60) - at200(120))).toBeLessThan(1e-3);
  });
});

describe('cluster switch with Reduce Motion on (accessible low-motion change)', () => {
  it('arrows and dots change at once, dimmed from the first commit, then brighten over the fade', () => {
    reduce = true;
    const { changes } = mount(0);
    expect(cluster().dataset.motion).toBe('reduced');
    for (const act_ of [() => button(NEXT).click(), () => dot(2).click(), () => button(PREV).click(), () => dot(4).click(), () => button(NEXT).click()]) {
      const before = snap().target;
      act(act_);
      const first = snap();
      // The new layout's first commit is already dimmed: never a frame of it at full opacity before the fade.
      expect(first.target).not.toBe(before);
      expect(first.pos).toBe(Math.round(first.pos));
      expect(wrap(first.pos)).toBe(first.target);
      expect(first.opacity).toBeCloseTo(FADE_FROM, 5);
      const frames = play();
      expect(frames.filter(fractional)).toHaveLength(0);
      for (let i = 1; i < frames.length; i++) expect(frames[i].opacity).toBeGreaterThanOrEqual(frames[i - 1].opacity);
      expect(frames.at(-1)!.opacity).toBe(1);
      expect(frames.length).toBeLessThanOrEqual(Math.ceil(FADE_MS / (1000 / 60)) + 2);
      expect(changes.at(-1)).toBe(first.target);
    }
    expect(snap().layout).toBe(0);
  });

  it('a swipe does not move the cluster, then fades in the new layout like a press', () => {
    reduce = true;
    mount(3);
    for (const [dx, to] of [[-300, 4], [-300, 0], [300, 4]] as const) {
      const during = touchSwipe(dx);
      expect(during.filter(fractional)).toHaveLength(0);
      expect(new Set(during.map((s) => s.geometry)).size).toBe(1);
      const first = snap();
      expect(first.layout).toBe(to);
      expect(first.opacity).toBeCloseTo(FADE_FROM, 5);
      expect(play().at(-1)!.opacity).toBe(1);
    }
    // A drag out and back to where it started, held still, changes nothing and does not fade.
    const layout = snap().layout;
    fireEvent.pointerDown(stage(), { pointerId: 4, clientX: 600, clientY: 100, pointerType: 'touch', button: 0 });
    for (const x of [570, 540, 510, 480, 510, 540, 570, 600, 600, 600, 600, 600, 600, 600, 600]) {
      advance(16);
      fireEvent.pointerMove(stage(), { pointerId: 4, clientX: x, clientY: 100, pointerType: 'touch' });
      frame(0);
      expect(fractional(snap())).toBe(false);
    }
    fireEvent.pointerUp(stage(), { pointerId: 4, clientX: 600, clientY: 100, pointerType: 'touch' });
    expect(snap().layout).toBe(layout);
    expect(snap().opacity).toBe(1);
  });

  it('follows the setting when it changes while the cluster is shown', () => {
    mount(0);
    expect(cluster().dataset.motion).toBe('full');
    reduce = true;
    act(() => mqlListeners.forEach((l) => l()));
    expect(cluster().dataset.motion).toBe('reduced');
    act(() => button(NEXT).click());
    expect(snap().pos).toBe(1);
  });

  it('switched on during a morph: the change lands on its target at once, with no further in-between frames', () => {
    for (const [press, to, settings] of [
      [() => button(NEXT).click(), 1, 'rendered'],
      [() => dot(4).click(), 4, 'rendered'],
      // The media query's event arrives, and an animation frame runs, before React renders the new setting.
      [() => button(PREV).click(), 4, 'frame first'],
    ] as const) {
      cleanup();
      reduce = false;
      mqlListeners.clear();
      const { changes } = mount(0);
      act(press);
      for (let i = 0; i < 8; i++) frame();
      const mid = snap();
      expect(fractional(mid)).toBe(true);
      expect(mid.target).toBe(to);
      reduce = true;
      if (settings === 'frame first') {
        // One task: the media query's event, then the pending animation frame, then React's render.
        act(() => {
          mqlListeners.forEach((l) => l());
          now += 1000 / 60;
          const cbs = [...queue.values()];
          queue = new Map();
          for (const cb of cbs) cb(now);
        });
      } else {
        act(() => mqlListeners.forEach((l) => l()));
      }
      const first = snap();
      expect(cluster().dataset.motion).toBe('reduced');
      expect(fractional(first)).toBe(false);
      expect(wrap(first.pos)).toBe(to);
      expect(first.layout).toBe(to);
      expect(first.opacity).toBeCloseTo(FADE_FROM, 5);
      const frames = play();
      expect(frames.filter(fractional)).toHaveLength(0);
      expect(new Set(frames.map((f) => f.geometry)).size).toBe(1);
      expect(frames.at(-1)!.opacity).toBe(1);
      expect(queue.size).toBe(0);
      // The selected dot and the saved choice agree with the layout shown.
      expect(snap().target).toBe(to);
      expect(dot(to).getAttribute('aria-current')).toBe('true');
      expect(changes.at(-1)).toBe(to);
      // And it stays reduced: the next press changes at once.
      act(() => button(NEXT).click());
      expect(fractional(snap())).toBe(false);
      expect(snap().layout).toBe(wrap(to + 1));
    }
  });

  it('switched on during a swipe: the cluster shows the layout it started from, stops following, and the release decides', () => {
    // Outcomes: swiped on (next layout), brought back and held (no change), cancelled (no change).
    for (const [xs, cancel, to] of [
      [[540, 480, 420, 360, 300, 300, 300], false, 1],
      [[540, 480, 540, 600, 600, 600, 600, 600, 600, 600], false, 0],
      [[540, 480, 420, 360, 300], true, 0],
    ] as const) {
      cleanup();
      reduce = false;
      mqlListeners.clear();
      const { changes } = mount(0);
      fireEvent.pointerDown(stage(), { pointerId: 5, clientX: 600, clientY: 100, pointerType: 'touch', button: 0 });
      for (const x of [580, 560, 540]) {
        advance(16);
        fireEvent.pointerMove(stage(), { pointerId: 5, clientX: x, clientY: 100, pointerType: 'touch' });
        frame(0);
      }
      expect(fractional(snap())).toBe(true);
      reduce = true;
      act(() => mqlListeners.forEach((l) => l()));
      expect(snap().pos).toBe(0);
      expect(snap().opacity).toBeCloseTo(FADE_FROM, 5);
      for (const x of xs) {
        advance(16);
        fireEvent.pointerMove(stage(), { pointerId: 5, clientX: x, clientY: 100, pointerType: 'touch' });
        frame(0);
        expect(snap().pos).toBe(0);
      }
      const x = xs.at(-1)!;
      if (cancel) fireEvent.pointerCancel(stage(), { pointerId: 5, clientX: x, clientY: 100, pointerType: 'touch' });
      else fireEvent.pointerUp(stage(), { pointerId: 5, clientX: x, clientY: 100, pointerType: 'touch' });
      expect(snap().pos).toBe(to);
      expect(snap().target).toBe(to);
      if (to !== 0) expect(snap().opacity).toBeCloseTo(FADE_FROM, 5);
      const frames = play();
      expect(frames.filter(fractional)).toHaveLength(0);
      expect(frames.at(-1)?.opacity ?? snap().opacity).toBe(1);
      expect(dot(to).getAttribute('aria-current')).toBe('true');
      expect(changes.at(-1) ?? 0).toBe(to);
    }
  });

  it("the page's reduced-motion CSS ends animations at once and creates no transitions", () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/global.css'), 'utf8');
    const blocks = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]);
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) {
      for (const m of b.matchAll(/transition(?:-duration)?\s*:\s*([^;!]+)/g)) expect(m[1].trim()).toMatch(/^(0s|0ms|0|none)$/);
      if (/animation-duration/.test(b)) expect(b).toMatch(/animation-iteration-count:\s*1\s*!important/);
    }
  });
});
