import { arc, clamp01, ease, lerp, lerpPts, poly, type Pts } from './geometry';

/**
 * The five cluster layouts as geometry in the 1000 × 360 drawing space.
 * They differ in composition, not only styling:
 *  0 · two large round dials (speed, engine/motor) with a compact centre display;
 *  1 · a wide angular layout: mirrored wing scales and a central digital speed;
 *  2 · one large central dial (rpm, or motor power on an EV) with compact supporting dials;
 *  3 · digital: oversized speed, a horizontal rpm/power bar and compact telemetry;
 *  4 · adaptive cruise: lead-car and lane view, set speed, gap choice, lead and target distances.
 * Every layout keeps speed and units, rpm or power, the gear or drive state,
 * the warning lights and the assist status on screen.
 */

export interface ScaleGeo {
  pts: Pts;
  /** +1: ticks and labels on the normal's side (towards a clockwise arc's centre); −1 the other side. */
  side: number;
  track: number;
  value: number;
  tick: number;
  tickOffset: number;
  label: number;
  labelSize: number;
  labelOpacity: number;
  /** Needle: from `inset` beyond the line (along the inward normal) for `len` inwards; a hub at its base. */
  needleInset: number;
  needleLen: number;
  needleWidth: number;
  hub: number;
  needleOpacity: number;
  opacity: number;
}

export interface Spot {
  x: number;
  y: number;
  size: number;
  opacity: number;
  /** Widest the text may be (drawing units): longer text is set smaller, then on two lines. */
  w?: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
}

export type TextId = 'speed' | 'unit' | 'gear' | 'mode' | 'drive' | 'aux' | 'assist' | 'setLabel' | 'set' | 'lead' | 'target';
export const TEXT_IDS: readonly TextId[] = ['speed', 'unit', 'gear', 'mode', 'drive', 'aux', 'assist', 'setLabel', 'set', 'lead', 'target'];

export interface LayoutGeo {
  speed: ScaleGeo;
  drive: ScaleGeo;
  aux: ScaleGeo;
  text: Record<TextId, Spot>;
  /** Warning-light row (centre, scale as `size`). */
  warnings: Spot;
  /** Shift-light row (centre, width as `size`). */
  shift: Spot;
  telemetry: Spot;
  /** Lane and lead-car view. */
  lane: Box;
  /** Gap choice buttons (HTML over the drawing). */
  gapSel: Box;
  /** Background screen panel. */
  screen: Box & { r: number };
}

const S = (x: number, y: number, size: number, opacity = 1, w?: number): Spot => (w === undefined ? { x, y, size, opacity } : { x, y, size, opacity, w });
const hidden = (x: number, y: number, size: number): Spot => ({ x, y, size, opacity: 0 });

const dial = (cx: number, cy: number, r: number, big: boolean, o: Partial<ScaleGeo> = {}): ScaleGeo => ({
  pts: arc(cx, cy, r, 135, 270),
  side: 1,
  track: big ? 6 : 4,
  value: big ? 8 : 6,
  tick: big ? 14 : 9,
  tickOffset: big ? 4 : 3,
  label: big ? 36 : 26,
  labelSize: big ? 17 : 14,
  labelOpacity: 1,
  needleInset: big ? 6 : 4,
  needleLen: r * 0.55,
  needleWidth: big ? 5 : 4,
  hub: 0,
  needleOpacity: 1,
  opacity: 1,
  ...o,
});

const bar = (corners: [number, number][], side: number, o: Partial<ScaleGeo> = {}, radius = 0): ScaleGeo => ({
  pts: poly(corners, radius),
  side,
  track: 10,
  value: 14,
  tick: 12,
  tickOffset: 12,
  label: 34,
  labelSize: 15,
  labelOpacity: 1,
  needleInset: -10,
  needleLen: 34,
  needleWidth: 5,
  hub: 0,
  needleOpacity: 1,
  opacity: 1,
  ...o,
});

const collapsed = (cx: number, cy: number, r: number): ScaleGeo => dial(cx, cy, r, false, { opacity: 0, labelOpacity: 0, needleOpacity: 0, needleLen: r * 0.6 });

/**
 * 0 · Two large round dials with a compact centre display. Nothing overlaps:
 * the dials keep ~10 units clear of the centre panel, the warning lights sit
 * below the panel (not across its edge), the tick labels sit far enough in for
 * a rim needle that never reaches them (it used to rest on the "0" at a
 * standstill), and the status text fits the panel's width.
 */
const TWIN_DIAL = { label: 48, needleInset: 3, needleLen: 24 } as const;
const twin: LayoutGeo = {
  speed: dial(242, 186, 146, true, TWIN_DIAL),
  drive: dial(758, 186, 146, true, TWIN_DIAL),
  aux: collapsed(500, 300, 34),
  text: {
    speed: S(242, 214, 66),
    unit: S(242, 246, 15),
    gear: S(500, 192, 96),
    mode: S(500, 102, 20),
    drive: S(758, 238, 16, 1, 150),
    aux: S(500, 230, 15, 0.85, 176),
    assist: S(500, 266, 15, 1, 176),
    setLabel: hidden(500, 266, 12),
    set: hidden(500, 266, 20),
    lead: hidden(500, 190, 14),
    target: hidden(500, 210, 12),
  },
  warnings: S(500, 322, 0.95),
  shift: S(500, 34, 190),
  telemetry: hidden(500, 230, 13),
  lane: { x: 500, y: 190, w: 120, h: 150, opacity: 0 },
  gapSel: { x: 500, y: 300, w: 200, h: 70, opacity: 0 },
  screen: { x: 500, y: 178, w: 196, h: 236, opacity: 1, r: 26 },
};

/**
 * 1 · Wide angular layout: mirrored wing scales, central digital speed. The
 * wings turn upwards through a rounded bend (radius WING_BEND): with a sharp
 * corner every tick label near it sat inside the corner, and the labels either
 * side of the bend (160/200 km/h, 3/4 ×1000 rpm) converged on one spot.
 */
const WING_BEND = 160;
const wing: LayoutGeo = {
  speed: bar(
    [
      [400, 282],
      [150, 282],
      [56, 86],
    ],
    1,
    { needleLen: 24 },
    WING_BEND,
  ),
  drive: bar(
    [
      [600, 282],
      [850, 282],
      [944, 86],
    ],
    -1,
    { needleLen: 24 },
    WING_BEND,
  ),
  aux: collapsed(500, 320, 30),
  text: {
    speed: S(500, 200, 112),
    unit: S(500, 232, 16),
    gear: S(500, 92, 40),
    mode: S(500, 48, 14),
    drive: S(810, 324, 15),
    aux: S(190, 324, 14, 0.85),
    assist: S(500, 350, 14, 1, 420),
    setLabel: hidden(500, 350, 12),
    set: hidden(500, 350, 20),
    lead: hidden(500, 200, 14),
    target: hidden(500, 220, 12),
  },
  warnings: S(500, 316, 0.9),
  shift: S(500, 12, 260),
  telemetry: hidden(500, 230, 13),
  lane: { x: 500, y: 150, w: 150, h: 160, opacity: 0 },
  gapSel: { x: 500, y: 300, w: 220, h: 70, opacity: 0 },
  // Ends above the scales' "0" ticks and labels (its lower corners used to sit on them).
  screen: { x: 500, y: 134, w: 232, h: 208, opacity: 0.55, r: 34 },
};

/** 2 · Large central dial (rpm or motor power) with compact supporting dials. */
const central: LayoutGeo = {
  // Labels further in than the ticks so the needles never reach them.
  speed: dial(170, 196, 104, false, { label: 40, needleLen: 22 }),
  drive: dial(500, 196, 160, true, { track: 8, value: 11, tick: 16, label: 56, labelSize: 19, needleLen: 40, needleWidth: 6 }),
  aux: dial(830, 196, 104, false, { label: 40, needleLen: 22 }),
  text: {
    speed: S(170, 222, 44),
    unit: S(170, 248, 14),
    gear: S(500, 222, 100),
    mode: S(500, 132, 18),
    drive: S(500, 254, 18, 1, 150),
    // Narrow enough to stay clear of the dial's needle and labels.
    aux: S(830, 220, 16, 1, 124),
    assist: S(830, 336, 14, 1, 300),
    setLabel: hidden(830, 336, 12),
    set: hidden(830, 336, 20),
    lead: hidden(500, 200, 14),
    target: hidden(500, 220, 12),
  },
  warnings: S(170, 338, 0.9),
  shift: S(500, 16, 210),
  telemetry: hidden(830, 200, 13),
  lane: { x: 500, y: 196, w: 120, h: 120, opacity: 0 },
  gapSel: { x: 830, y: 300, w: 220, h: 70, opacity: 0 },
  screen: { x: 500, y: 200, w: 180, h: 170, opacity: 0, r: 85 },
};

/** 3 · Digital: oversized speed, horizontal rpm/power bar, compact telemetry. */
const digital: LayoutGeo = {
  speed: bar(
    [
      [80, 292],
      [560, 292],
    ],
    1,
    { track: 4, value: 6, tick: 6, tickOffset: 6, label: 24, labelSize: 14, labelOpacity: 0.9, needleInset: -7, needleLen: 18, needleWidth: 3 },
  ),
  drive: bar(
    [
      [70, 62],
      [930, 62],
    ],
    1,
    { track: 18, value: 18, tick: 8, tickOffset: 14, label: 37, labelSize: 15, needleInset: -13, needleLen: 44, needleWidth: 4 },
  ),
  aux: collapsed(870, 300, 26),
  text: {
    speed: S(300, 244, 172),
    unit: S(545, 244, 22),
    gear: S(705, 222, 104),
    mode: S(705, 136, 18),
    drive: S(705, 266, 17),
    aux: hidden(870, 150, 14),
    assist: S(805, 300, 15, 1, 300),
    setLabel: hidden(805, 300, 12),
    set: hidden(805, 300, 20),
    lead: hidden(500, 200, 14),
    target: hidden(500, 220, 12),
  },
  warnings: S(805, 338, 0.9),
  shift: S(500, 18, 320),
  telemetry: S(880, 140, 14),
  lane: { x: 500, y: 200, w: 120, h: 140, opacity: 0 },
  gapSel: { x: 805, y: 300, w: 220, h: 70, opacity: 0 },
  screen: { x: 300, y: 205, w: 470, h: 150, opacity: 0, r: 30 },
};

/** 4 · Adaptive cruise: lead-car and lane view with the gap choice, set speed and distances. */
const acc: LayoutGeo = {
  speed: dial(150, 182, 118, false, { labelOpacity: 0, tick: 8, needleInset: 4, needleLen: 22, needleWidth: 4, hub: 0, track: 4, value: 7 }),
  drive: dial(150, 182, 100, false, { labelOpacity: 0, tick: 0, tickOffset: 0, needleOpacity: 0, track: 3, value: 5, needleLen: 10, hub: 0 }),
  aux: collapsed(150, 300, 24),
  text: {
    speed: S(150, 200, 66),
    unit: S(150, 234, 14),
    gear: S(170, 340, 36),
    mode: S(118, 336, 16),
    drive: S(150, 258, 13),
    aux: hidden(150, 280, 12),
    assist: S(850, 162, 16, 1, 290),
    setLabel: S(850, 40, 13),
    // Set speed: clearly smaller than the actual speed (66) so the actual speed stays primary; green while active.
    set: S(850, 96, 44),
    lead: S(850, 324, 17),
    target: S(850, 348, 14),
  },
  warnings: S(150, 22, 0.9),
  shift: { x: 150, y: 8, size: 120, opacity: 0 },
  telemetry: hidden(850, 200, 13),
  lane: { x: 500, y: 190, w: 340, h: 340, opacity: 1 },
  gapSel: { x: 850, y: 242, w: 300, h: 122, opacity: 1 },
  screen: { x: 500, y: 190, w: 340, h: 340, opacity: 0, r: 30 },
};

export const LAYOUTS: readonly LayoutGeo[] = [twin, wing, central, digital, acc];
export const LAYOUT_COUNT = LAYOUTS.length;

/** Index of the adaptive cruise layout (its gap buttons are interactive). */
export const ACC_LAYOUT = 4;

// ---------------------------------------------------------------------------
// Interpolation. Readouts lead slightly; scales follow; elements that only one
// layout shows fade out early or in late, so the two never crowd each other.

const tReadout = (t: number) => ease(t / 0.9);
const tScale = (t: number) => ease((t - 0.08) / 0.92);

function fade(a: number, b: number, t: number): number {
  if (a > 0 && b > 0) return lerp(a, b, ease(t));
  return a * (1 - ease(t / 0.6)) + b * ease((t - 0.4) / 0.6);
}

function mixScale(a: ScaleGeo, b: ScaleGeo, t: number): ScaleGeo {
  const u = tScale(t);
  // Tick labels dip while a scale reshapes (on mirrored scales they also change sides), so crossing paths never clutter.
  const dip = 1 - 0.85 * Math.sin(Math.PI * clamp01(t));
  return {
    pts: lerpPts(a.pts, b.pts, u),
    side: lerp(a.side, b.side, u),
    track: lerp(a.track, b.track, u),
    value: lerp(a.value, b.value, u),
    tick: lerp(a.tick, b.tick, u),
    tickOffset: lerp(a.tickOffset, b.tickOffset, u),
    label: lerp(a.label, b.label, u),
    labelSize: lerp(a.labelSize, b.labelSize, u),
    labelOpacity: fade(a.labelOpacity, b.labelOpacity, t) * dip,
    needleInset: lerp(a.needleInset, b.needleInset, u),
    needleLen: lerp(a.needleLen, b.needleLen, u),
    needleWidth: lerp(a.needleWidth, b.needleWidth, u),
    hub: lerp(a.hub, b.hub, u),
    needleOpacity: fade(a.needleOpacity, b.needleOpacity, t),
    opacity: fade(a.opacity, b.opacity, t),
  };
}

function mixSpot(a: Spot, b: Spot, t: number): Spot {
  const u = tReadout(t);
  const out: Spot = { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), size: lerp(a.size, b.size, u), opacity: fade(a.opacity, b.opacity, t) };
  if (a.w !== undefined || b.w !== undefined) out.w = lerp(a.w ?? b.w!, b.w ?? a.w!, u);
  return out;
}

function mixBox<B extends Box>(a: B, b: B, t: number): B {
  const u = tScale(t);
  const out = { ...a };
  for (const k of Object.keys(a) as (keyof B)[]) {
    if (k === 'opacity') continue;
    (out[k] as number) = lerp(a[k] as number, b[k] as number, u);
  }
  out.opacity = fade(a.opacity, b.opacity, t);
  return out;
}

/** The cluster at `t` between layouts `a` and `b` (0 = a, 1 = b). */
export function mixLayouts(a: LayoutGeo, b: LayoutGeo, t: number): LayoutGeo {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const text = {} as Record<TextId, Spot>;
  for (const id of TEXT_IDS) text[id] = mixSpot(a.text[id], b.text[id], t);
  return {
    speed: mixScale(a.speed, b.speed, t),
    drive: mixScale(a.drive, b.drive, t),
    aux: mixScale(a.aux, b.aux, t),
    text,
    warnings: mixSpot(a.warnings, b.warnings, t),
    shift: mixSpot(a.shift, b.shift, t),
    telemetry: mixSpot(a.telemetry, b.telemetry, t),
    lane: mixBox(a.lane, b.lane, t),
    gapSel: mixBox(a.gapSel, b.gapSel, t),
    screen: mixBox(a.screen, b.screen, t),
  };
}

/** Geometry at a continuous position (layouts repeat every LAYOUT_COUNT). */
export function layoutAt(pos: number): LayoutGeo {
  const i = Math.floor(pos);
  const t = pos - i;
  const n = LAYOUT_COUNT;
  const a = LAYOUTS[((i % n) + n) % n];
  if (t < 1e-6) return a;
  return mixLayouts(a, LAYOUTS[(((i + 1) % n) + n) % n], t);
}
