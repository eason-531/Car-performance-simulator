import { describe, expect, it } from 'vitest';
import { speedDial } from '../../../lib/speedDial';
import { pointAt } from '../geometry';
import { fitText, fracOf, needleLength, placeLabels, textWidth, type LabelScale } from '../labels';
import { LAYOUTS, type LayoutGeo, type ScaleGeo, type Spot, type TextId } from '../layouts';

/**
 * Nothing on a resting cluster layout overlaps what it should not (owner report
 * on the two-dial layout, December 2): needles never cover tick labels (the
 * speed needle rested on "0"), the dials stay clear of the centre panel, the
 * warning lights do not sit across the panel's edge or touch the dials, and
 * readouts (with worst-case content) fit beside the scales and each other.
 */

type Box = { x0: number; y0: number; x1: number; y1: number; what: string };
type Seg = { ax: number; ay: number; bx: number; by: number; r: number; what: string };

const MARGIN = 3;
const box = (cx: number, cy: number, w: number, h: number, what: string): Box => ({ x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2, what });
const boxesHit = (a: Box, b: Box) => a.x0 < b.x1 + MARGIN && b.x0 < a.x1 + MARGIN && a.y0 < b.y1 + MARGIN && b.y0 < a.y1 + MARGIN;
function segBoxHit(s: Seg, b: Box): boolean {
  // Distance from the segment to the box, by sampling (segments are short).
  for (let k = 0; k <= 24; k++) {
    const x = s.ax + ((s.bx - s.ax) * k) / 24;
    const y = s.ay + ((s.by - s.ay) * k) / 24;
    const dx = Math.max(b.x0 - x, 0, x - b.x1);
    const dy = Math.max(b.y0 - y, 0, y - b.y1);
    if (Math.hypot(dx, dy) < s.r + MARGIN) return true;
  }
  return false;
}
/** A rectangle's outline (the centre panel's border) as four thin segments. */
const outline = (b: Box, what: string): Seg[] => [
  { ax: b.x0, ay: b.y0, bx: b.x1, by: b.y0, r: 0.75, what },
  { ax: b.x1, ay: b.y0, bx: b.x1, by: b.y1, r: 0.75, what },
  { ax: b.x1, ay: b.y1, bx: b.x0, by: b.y1, r: 0.75, what },
  { ax: b.x0, ay: b.y1, bx: b.x0, by: b.y0, r: 0.75, what },
];

interface Content {
  name: string;
  speed: LabelScale;
  drive: LabelScale;
  aux: LabelScale;
  lights: number;
  text: Record<TextId, string>;
}
const plain = String;
const sd = speedDial(322);
const ICE: Content = {
  name: 'stepped ICE (Cadillac CT5-V)',
  speed: { min: 0, max: sd.max, majorStep: sd.step, format: plain },
  drive: { min: 0, max: 7, majorStep: 1, format: plain },
  aux: { min: -1, max: 2, majorStep: 1, format: (v) => (v > 0 ? `+${v}` : String(v)) },
  lights: 5,
  text: {
    speed: '888',
    unit: 'km/h',
    gear: '10',
    mode: 'M',
    drive: '6,550 rpm',
    aux: '−0.48 bar boost',
    assist: 'AUTO DRIVE · accelerating · max 120',
    setLabel: 'SET SPEED · STANDBY',
    set: '250',
    lead: 'Lead 123 m · 12.3 s',
    target: 'Target 250 m · 0.25 s · custom',
  },
};
const sdEv = speedDial(258);
const EV: Content = {
  name: 'electric with boost and launch lights (Ioniq 5 N e-Shift)',
  speed: { min: 0, max: sdEv.max, majorStep: sdEv.step, format: plain },
  drive: { min: 0, max: 500, majorStep: 100, format: plain },
  aux: { min: 0, max: 22, majorStep: 2, format: plain },
  lights: 6,
  text: { ...ICE.text, gear: 'D', mode: 'e-CVT', drive: '478 kW · boost', aux: '12,345 rpm', assist: 'AUTO DRIVE OFF · switched off' },
};

/** Average character width (fraction of the size) by readout, generous. */
const EM: Partial<Record<TextId, number>> = { assist: 0.68, setLabel: 0.68, mode: 0.75 };

function elements(g: LayoutGeo, c: Content) {
  const scaleSegs: Seg[] = [];
  const needles: Seg[] = [];
  const labels: Box[] = [];
  for (const [name, s, d] of [
    ['speed', g.speed, c.speed],
    ['drive', g.drive, c.drive],
    ['aux', g.aux, c.aux],
  ] as [string, ScaleGeo, LabelScale][]) {
    if (s.opacity < 0.5) continue;
    const half = Math.max(s.track + 1, s.value) / 2;
    for (let i = 0; i < s.pts.length / 2 - 1; i++) scaleSegs.push({ ax: s.pts[2 * i], ay: s.pts[2 * i + 1], bx: s.pts[2 * i + 2], by: s.pts[2 * i + 3], r: half, what: `${name} scale` });
    if (s.tick > 0.5) {
      const majors = Math.round((d.max - d.min) / d.majorStep);
      for (let i = 0; i <= majors; i++) {
        const p = pointAt(s.pts, fracOf(d, d.min + i * d.majorStep));
        const n = [p.nx * s.side, p.ny * s.side];
        scaleSegs.push({ ax: p.x + n[0] * s.tickOffset, ay: p.y + n[1] * s.tickOffset, bx: p.x + n[0] * (s.tickOffset + s.tick), by: p.y + n[1] * (s.tickOffset + s.tick), r: 1, what: `${name} tick` });
      }
    }
    if (s.labelOpacity >= 0.5) for (const l of placeLabels(s, d)) if (l.opacity >= 0.5) labels.push({ ...box(l.x, l.y, l.w, l.h, `${name} label ${l.text}`) });
    if (s.needleOpacity >= 0.5) {
      const len = needleLength(s, d);
      for (let k = 0; k <= 200; k++) {
        const p = pointAt(s.pts, k / 200);
        const n = [p.nx * s.side, p.ny * s.side];
        const ax = p.x + n[0] * s.needleInset;
        const ay = p.y + n[1] * s.needleInset;
        needles.push({ ax, ay, bx: ax + n[0] * len, by: ay + n[1] * len, r: s.needleWidth / 2, what: `${name} needle at ${(k / 2).toFixed(1)} %` });
      }
    }
  }
  const texts: Box[] = [];
  for (const [id, sp] of Object.entries(g.text) as [TextId, Spot][]) {
    if (sp.opacity < 0.5) continue;
    const em = EM[id] ?? 0.6;
    const fit = fitText(c.text[id], sp.size, sp.w, em);
    fit.lines.forEach((line, k) => {
      const y = fit.lines.length > 1 ? sp.y - 0.62 * fit.size + k * 1.18 * fit.size : sp.y;
      // Cap height above the baseline; descenders only where the text has them.
      const below = /[gjpqy,]/.test(line) ? 0.22 : 0.02;
      texts.push({ x0: sp.x - textWidth(line, fit.size, em) / 2, x1: sp.x + textWidth(line, fit.size, em) / 2, y0: y - 0.74 * fit.size, y1: y + below * fit.size, what: `${id} text` });
    });
  }
  const lw = (c.lights * 62 + (c.lights - 1) * 6) * g.warnings.size;
  const lights = box(g.warnings.x, g.warnings.y, lw, 26 * g.warnings.size, 'warning lights');
  const shift = g.shift.opacity >= 0.5 ? box(g.shift.x, g.shift.y, g.shift.size, 8, 'shift lights') : null;
  const screen = g.screen.opacity >= 0.5 ? box(g.screen.x, g.screen.y, g.screen.w, g.screen.h, 'centre panel') : null;
  return { scaleSegs, needles, labels, texts, lights, shift, screen };
}

function violations(g: LayoutGeo, c: Content): string[] {
  const e = elements(g, c);
  const out: string[] = [];
  const add = (a: { what: string }, b: { what: string }) => out.push(`${a.what} × ${b.what}`);
  // Needles never cover a tick label.
  for (const n of e.needles) for (const l of e.labels) if (segBoxHit(n, l)) add(n, l);
  // The warning lights and shift lights touch nothing else.
  for (const row of [e.lights, e.shift].filter((b): b is Box => b !== null)) {
    for (const s of [...e.scaleSegs, ...e.needles]) if (segBoxHit(s, row)) add(row, s);
    for (const b of [...e.labels, ...e.texts]) if (boxesHit(row, b)) add(row, b);
    if (e.screen) for (const s of outline(e.screen, 'centre panel edge')) if (segBoxHit(s, row)) add(row, s);
  }
  if (e.shift && boxesHit(e.lights, e.shift)) add(e.lights, e.shift);
  // Readouts clear of every scale, its labels and needles, and of each other.
  for (const t of e.texts) {
    for (const s of [...e.scaleSegs, ...e.needles]) if (segBoxHit(s, t)) add(t, s);
    for (const l of e.labels) if (boxesHit(t, l)) add(t, l);
    if (e.screen) for (const s of outline(e.screen, 'centre panel edge')) if (segBoxHit(s, t)) add(t, s);
  }
  for (let i = 0; i < e.texts.length; i++) for (let j = i + 1; j < e.texts.length; j++) if (e.texts[i].what !== e.texts[j].what && boxesHit(e.texts[i], e.texts[j])) add(e.texts[i], e.texts[j]);
  // The centre panel's edge crosses no scale, tick, label or needle.
  if (e.screen) {
    for (const edge of outline(e.screen, 'centre panel edge')) {
      for (const s of [...e.scaleSegs, ...e.needles]) {
        // Segment–segment closeness by sampling one against the other's box.
        const b = { x0: Math.min(edge.ax, edge.bx), x1: Math.max(edge.ax, edge.bx), y0: Math.min(edge.ay, edge.by), y1: Math.max(edge.ay, edge.by), what: edge.what };
        if (segBoxHit(s, b)) add(edge, s);
      }
      for (const l of e.labels) if (segBoxHit(edge, l)) add(edge, l);
    }
  }
  return [...new Set(out)];
}

describe('cluster layouts: nothing overlaps', () => {
  for (const c of [ICE, EV]) {
    it.each(LAYOUTS.map((g, i) => [i + 1, g] as [number, LayoutGeo]))(`layout %i (${c.name})`, (_, g) => {
      expect(violations(g, c)).toEqual([]);
    });
  }

  it('the two-dial layout: dials ≥ 8 units clear of the centre panel, lights fully below it', () => {
    const g = LAYOUTS[0];
    const panel = box(g.screen.x, g.screen.y, g.screen.w, g.screen.h, 'panel');
    for (const s of [g.speed, g.drive]) {
      for (let i = 0; i < s.pts.length / 2; i++) {
        const x = s.pts[2 * i];
        const y = s.pts[2 * i + 1];
        const d = Math.hypot(Math.max(panel.x0 - x, 0, x - panel.x1), Math.max(panel.y0 - y, 0, y - panel.y1));
        expect(d - s.value / 2).toBeGreaterThanOrEqual(8);
      }
    }
    const lightsTop = g.warnings.y - 13 * g.warnings.size;
    expect(lightsTop - panel.y1).toBeGreaterThanOrEqual(8);
  });

  it('a long status is fitted to its width (smaller, then two lines)', () => {
    expect(fitText('ASSIST OFF', 15, 176, 0.68)).toEqual({ size: 15, lines: ['ASSIST OFF'] });
    const two = fitText('AUTO DRIVE · accelerating · max 120', 15, 176, 0.68);
    // The split that makes the longest line shortest.
    expect(two.lines).toEqual(['AUTO DRIVE', 'accelerating · max 120']);
    expect(textWidth(two.lines[0], two.size, 0.68)).toBeLessThanOrEqual(176 + 1e-9);
    expect(two.size).toBeGreaterThan(10);
  });
});
