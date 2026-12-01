import { pointAt } from './geometry';
import type { ScaleGeo } from './layouts';

/** The static part of a scale's data that places its ticks and labels. */
export interface LabelScale {
  min: number;
  max: number;
  majorStep: number;
  format: (v: number) => string;
}

export interface LabelPlacement {
  /** Index of the major tick (0 at `min`). */
  i: number;
  value: number;
  text: string;
  /** Centre, drawing units: on the tick's own normal, `g.label` from the line. */
  x: number;
  y: number;
  /** Estimated box (digits, signs) in drawing units. */
  w: number;
  h: number;
  /** 1 = shown; secondary labels fade (continuously) where the labels would crowd. */
  opacity: number;
}

/** Width of one character of a tick label (tabular figures, semibold) as a fraction of the font size; generous. */
const CHAR_W = 0.62;
const LINE_H = 0.8;

const smooth = (x: number) => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
};

export const fracOf = (d: Pick<LabelScale, 'min' | 'max'>, v: number) => (Math.min(d.max, Math.max(d.min, v)) - d.min) / (d.max - d.min);

/** Clear space between two label boxes (negative when they overlap), drawing units. */
export function labelSeparation(a: Pick<LabelPlacement, 'x' | 'y' | 'w' | 'h'>, b: Pick<LabelPlacement, 'x' | 'y' | 'w' | 'h'>): number {
  return Math.max(Math.abs(a.x - b.x) - (a.w + b.w) / 2, Math.abs(a.y - b.y) - (a.h + b.h) / 2);
}

/**
 * Tick labels for a scale on its current geometry. Every label sits at its own
 * tick (along that tick's normal). Where neighbouring labels would leave less
 * than 0.4 em of clear space between them — a long EV power scale on a dial,
 * say — every second label fades out (every fourth if that is still too
 * tight), keeping the labels on multiples of the stride from zero; at 0.15 em
 * they are gone. The fade is a smooth function of the measured spacing, so a
 * scale reshaping between layouts never makes labels pop in or out.
 */
export function placeLabels(g: ScaleGeo, d: LabelScale): LabelPlacement[] {
  const majors = Math.round((d.max - d.min) / d.majorStep);
  const out: LabelPlacement[] = [];
  for (let i = 0; i <= majors; i++) {
    const value = d.min + i * d.majorStep;
    const p = pointAt(g.pts, fracOf(d, value));
    const text = d.format(value);
    out.push({
      i,
      value,
      text,
      x: p.x + p.nx * g.side * g.label,
      y: p.y + p.ny * g.side * g.label,
      w: Math.max(1, text.length) * CHAR_W * g.labelSize,
      h: LINE_H * g.labelSize,
      opacity: 1,
    });
  }
  if (out.length < 3) return out;
  // Strides count from the label nearest zero (boost scales start below zero), so 0 always stays.
  const zero = out.reduce((best, l) => (Math.abs(l.value) < Math.abs(out[best].value) ? l.i : best), 0);
  const minSep = (stride: number) => {
    const kept = out.filter((l) => (l.i - zero) % stride === 0);
    let m = Infinity;
    for (let k = 1; k < kept.length; k++) m = Math.min(m, labelSeparation(kept[k - 1], kept[k]));
    return m;
  };
  // Fully shown with at least 0.4 em of clear space to the neighbour, gone at 0.15 em.
  const clear = 0.15 * g.labelSize;
  const full = 0.4 * g.labelSize;
  const keep = (sep: number) => smooth((sep - clear) / (full - clear));
  const o2 = keep(minSep(1));
  const o4 = keep(minSep(2));
  for (const l of out) {
    const k = Math.abs(l.i - zero);
    if (k % 2 === 1) l.opacity = Math.min(o2, o4);
    else if (k % 4 === 2) l.opacity = o4;
  }
  return out;
}
