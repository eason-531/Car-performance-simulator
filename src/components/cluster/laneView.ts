import type { LeadView, TrafficCarView } from '../../assist/liveDrive';
import { LANE_COUNT, PLAYER_LENGTH_M } from '../../assist/traffic';
import { DASH_LENGTH_M, DASH_PERIOD_M } from '../roadGeometry';

/**
 * The adaptive-cruise layout's lane view: the road ahead in perspective with
 * the player's car, traffic, the lead, the measured gap and the selected
 * target. Like the road strip (roadGeometry / roadCanvas) it is one scene per
 * frame, painted on a canvas in one pass: an SVG with one element per car can
 * be repainted piecemeal by iPad Safari, which left car bodies from earlier
 * frames beside the player and piled up at the horizon.
 *
 * One projection maps every point (lateral position in lanes, distance ahead
 * of the player's front bumper in metres) to the drawing: lane markings, the
 * road edges, every car body (a trapezoid from its rear bumper to its front
 * bumper, its width in lanes), the gap band and the target. So a car holding
 * its lane stays centred in it at its projected depth, queued cars keep the
 * gaps they have, a lane change moves continuously, and the player's car ends
 * at distance 0, where the measured gap starts.
 */

/** Drawn road ahead of the player's front bumper, m. */
export const LANE_RANGE_M = 130;
/** Cars fade out over this last stretch of the drawn road (by position, so nothing flashes at the edge), m. */
export const LANE_FADE_M = 22;
/** Drawn road behind the player's front bumper (the player's car and a margin), m. */
export const LANE_BEHIND_M = PLAYER_LENGTH_M + 1.5;
/** Depth compression: nearer metres get more room. */
const DEPTH_GAMMA = 0.45;
/** Width scale at the far end of the drawn road (1 at the near end). */
const FAR_SCALE = 0.24;
/** Body widths in lanes (a 3.5 m lane: car ≈ 1.9 m, van ≈ 2.0 m, truck ≈ 2.5 m). */
const HALF_WIDTH: Record<TrafficCarView['kind'] | 'own', number> = { own: 0.27, car: 0.27, van: 0.29, truck: 0.35 };
/** Half width of the gap band, lanes. */
const BAND_HALF = 0.2;

export interface LaneBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Four corners: rear-left, rear-right, front-right, front-left (drawing units). */
export type Quad = [number, number][];

export interface LaneCarShape {
  id: number | 'own';
  role: 'own' | 'lead' | 'other';
  quad: Quad;
  /** Windscreen and roof (darker), inside the body: reads as a car seen from behind and above. */
  roof: Quad | null;
  alpha: number;
  cutIn: boolean;
  /** Simulation values the shape was drawn from (lanes, metres from the player's front bumper). */
  lat: number;
  rearM: number;
  frontM: number;
}

export interface LaneTarget {
  /** Selected target distance in force, m. */
  m: number;
  /** Beyond the drawn road: marked at the far end instead. */
  beyond: boolean;
  y: number;
  x1: number;
  x2: number;
  active: boolean;
}

export interface LaneScene {
  box: LaneBox;
  top: number;
  bottom: number;
  playerLat: number;
  /** Road surface and the player's lane. */
  road: Quad;
  ownLane: Quad;
  /** Road edges (solid) and lane lines: each line from the near end to the far end. */
  edges: [number, number, number, number][];
  /** Lane-line dashes, moving with the distance driven. */
  dashes: [number, number, number, number][];
  /** Far to near; the player's car last. */
  cars: LaneCarShape[];
  /** Measured gap from the player's front bumper to the lead's rear bumper (null without a lead in range). */
  band: { quad: Quad; short: boolean } | null;
  target: LaneTarget;
}

export interface LaneInput {
  lat: number;
  cars: readonly TrafficCarView[];
  lead: LeadView | null;
  targetM: number;
  following: boolean;
  distanceM: number;
}

export interface LaneProjection {
  top: number;
  bottom: number;
  /** Depth (m ahead of the player's front bumper) → drawing y. */
  y: (d: number) => number;
  /** Width scale at depth d. */
  sc: (d: number) => number;
  /** Lateral position (lanes) at depth d → drawing x. */
  x: (lat: number, d: number) => number;
}

export function laneProjection(b: LaneBox, playerLat: number): LaneProjection {
  const top = b.y - b.h / 2 + 34;
  const bottom = b.y + b.h / 2 - 6;
  const laneW = b.w / 3.1;
  const span = LANE_RANGE_M + LANE_BEHIND_M;
  const z = (d: number) => Math.pow(Math.min(1, Math.max(0, (d + LANE_BEHIND_M) / span)), DEPTH_GAMMA);
  const y = (d: number) => bottom - (bottom - top) * z(d);
  const sc = (d: number) => 1 - (1 - FAR_SCALE) * z(d);
  const x = (lat: number, d: number) => b.x + (lat - playerLat) * laneW * sc(d);
  return { top, bottom, y, sc, x };
}

/** The cabin: the middle of the body's length, inset from its sides (none where the body is mostly clipped). */
function roofOf(p: LaneProjection, lat: number, half: number, rear: number, front: number, near: number, far: number): Quad | null {
  const len = front - rear;
  const r0 = rear + 0.28 * len;
  const r1 = front - 0.3 * len;
  if (r0 < near || r1 > far) return null;
  return quad(p, lat, half * 0.72, r0, r1);
}

const smooth = (u: number) => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};

/** Opacity of a body whose rear bumper is `rearM` ahead: 1 until the last LANE_FADE_M of the road, 0 from its far end. */
export function laneFade(rearM: number): number {
  return smooth((LANE_RANGE_M - rearM) / LANE_FADE_M);
}

function quad(p: LaneProjection, lat: number, half: number, d0: number, d1: number): Quad {
  return [
    [p.x(lat - half, d0), p.y(d0)],
    [p.x(lat + half, d0), p.y(d0)],
    [p.x(lat + half, d1), p.y(d1)],
    [p.x(lat - half, d1), p.y(d1)],
  ];
}

/** Everything the lane view draws for one frame. */
export function laneScene(b: LaneBox, a: LaneInput): LaneScene {
  const p = laneProjection(b, a.lat);
  const near = -LANE_BEHIND_M;
  const far = LANE_RANGE_M;
  const left = -0.5;
  const right = LANE_COUNT - 0.5;
  const ownLaneIdx = Math.min(LANE_COUNT - 1, Math.max(0, Math.round(a.lat)));
  const edges: LaneScene['edges'] = [left, right].map((l) => [p.x(l, near), p.y(near), p.x(l, far), p.y(far)]);
  const dashes: LaneScene['dashes'] = [];
  // Dashes at fixed road positions (period and length as on the road strip), so they move with the distance driven.
  const first = Math.floor((a.distanceM + near) / DASH_PERIOD_M) * DASH_PERIOD_M - a.distanceM;
  for (let s = first; s < far; s += DASH_PERIOD_M) {
    const d0 = Math.max(near, s);
    const d1 = Math.min(far, s + DASH_LENGTH_M);
    if (d1 <= d0) continue;
    for (let l = 0.5; l < right; l += 1) dashes.push([p.x(l, d0), p.y(d0), p.x(l, d1), p.y(d1)]);
  }
  const leadId = a.lead?.id ?? null;
  const cars: LaneCarShape[] = [];
  for (const c of a.cars) {
    const front = c.dx;
    const rear = c.dx - c.lengthM;
    if (front <= near || rear >= far) continue;
    const alpha = laneFade(rear);
    if (alpha <= 0.002) continue;
    const isLead = c.id === leadId;
    cars.push({
      id: c.id,
      role: isLead ? 'lead' : 'other',
      quad: quad(p, c.lat, HALF_WIDTH[c.kind], Math.max(near, rear), Math.min(far, front)),
      roof: roofOf(p, c.lat, HALF_WIDTH[c.kind], rear, front, near, far),
      alpha,
      cutIn: isLead && !!a.lead?.cutIn,
      lat: c.lat,
      rearM: rear,
      frontM: front,
    });
  }
  // Far to near, the lead over other traffic at the same depth.
  cars.sort((u, v) => v.rearM - u.rearM || (u.role === 'lead' ? 1 : 0) - (v.role === 'lead' ? 1 : 0));
  cars.push({
    id: 'own',
    role: 'own',
    quad: quad(p, a.lat, HALF_WIDTH.own, -PLAYER_LENGTH_M, 0),
    roof: roofOf(p, a.lat, HALF_WIDTH.own, -PLAYER_LENGTH_M, 0, near, far),
    alpha: 1,
    cutIn: false,
    lat: a.lat,
    rearM: -PLAYER_LENGTH_M,
    frontM: 0,
  });
  const lead = a.lead;
  const band = lead && lead.gapM > 0 ? { quad: quad(p, a.lat, BAND_HALF, 0, Math.min(far, lead.gapM)), short: lead.gapM < a.targetM * 0.8 } : null;
  const beyond = a.targetM > far;
  const tm = Math.min(far, Math.max(0, a.targetM));
  return {
    box: b,
    top: p.top,
    bottom: p.bottom,
    playerLat: a.lat,
    road: quad(p, (left + right) / 2, (right - left) / 2, near, far),
    ownLane: quad(p, ownLaneIdx, 0.5, near, far),
    edges,
    dashes,
    cars,
    band,
    target: { m: a.targetM, beyond, y: p.y(tm), x1: p.x(a.lat - 0.5, tm), x2: p.x(a.lat + 0.5, tm), active: a.following },
  };
}

/** The subset of CanvasRenderingContext2D the painter uses (a recorder stands in for it in tests). */
export type LanePainter = Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'fill' | 'stroke' | 'rect' | 'clip' | 'setLineDash'> & {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
};

export const LANE_COLORS = {
  ownLane: 'rgba(57, 135, 229, 0.1)',
  edge: '#c3c2b7',
  dash: '#898781',
  other: '#3a3f46',
  otherStroke: 'rgba(0, 0, 0, 0.45)',
  lead: '#f0efec',
  cutIn: '#fab219',
  band: 'rgba(12, 163, 12, 0.16)',
  bandShort: 'rgba(250, 178, 25, 0.22)',
  target: '#c3c2b7',
  targetActive: '#3fcf3f',
  roof: 'rgba(10, 12, 15, 0.32)',
};

function pathQuad(ctx: LanePainter, q: Quad): void {
  ctx.beginPath();
  ctx.moveTo(q[0][0], q[0][1]);
  for (let i = 1; i < q.length; i++) ctx.lineTo(q[i][0], q[i][1]);
  ctx.closePath();
}

function seg(ctx: LanePainter, s: [number, number, number, number]): void {
  ctx.beginPath();
  ctx.moveTo(s[0], s[1]);
  ctx.lineTo(s[2], s[3]);
  ctx.stroke();
}

/**
 * Paints one scene in drawing units (the caller sets the transform and clears
 * the canvas): road, lane markings, gap band, every car, the target.
 */
export function paintLane(ctx: LanePainter, s: LaneScene, playerColor: string, opacity: number): void {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.beginPath();
  ctx.rect(s.box.x - s.box.w / 2, s.box.y - s.box.h / 2, s.box.w, s.box.h);
  ctx.clip();
  ctx.lineJoin = 'round';
  pathQuad(ctx, s.ownLane);
  ctx.fillStyle = LANE_COLORS.ownLane;
  ctx.fill();
  ctx.lineCap = 'butt';
  ctx.strokeStyle = LANE_COLORS.edge;
  ctx.lineWidth = 2.5;
  for (const e of s.edges) seg(ctx, e);
  ctx.strokeStyle = LANE_COLORS.dash;
  ctx.lineWidth = 2;
  for (const d of s.dashes) seg(ctx, d);
  if (s.band) {
    pathQuad(ctx, s.band.quad);
    ctx.fillStyle = s.band.short ? LANE_COLORS.bandShort : LANE_COLORS.band;
    ctx.fill();
  }
  for (const c of s.cars) {
    ctx.globalAlpha = opacity * c.alpha;
    pathQuad(ctx, c.quad);
    ctx.fillStyle = c.role === 'own' ? playerColor : c.role === 'lead' ? (c.cutIn ? LANE_COLORS.cutIn : LANE_COLORS.lead) : LANE_COLORS.other;
    ctx.fill();
    if (c.role === 'other') {
      ctx.strokeStyle = LANE_COLORS.otherStroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (c.roof) {
      pathQuad(ctx, c.roof);
      ctx.fillStyle = LANE_COLORS.roof;
      ctx.fill();
    }
  }
  ctx.globalAlpha = opacity;
  // The selected target: a bracket across the player's lane at its distance, or (beyond the drawn road) a
  // dashed bracket with an arrow at the far end; the measured gap is the band, never the bracket.
  const t = s.target;
  ctx.strokeStyle = t.active ? LANE_COLORS.targetActive : LANE_COLORS.target;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  if (t.beyond) ctx.setLineDash([5, 5]);
  seg(ctx, [t.x1, t.y, t.x2, t.y]);
  ctx.setLineDash([]);
  if (t.beyond) {
    const cx = (t.x1 + t.x2) / 2;
    seg(ctx, [cx - 7, t.y + 2, cx, t.y - 6]);
    seg(ctx, [cx, t.y - 6, cx + 7, t.y + 2]);
  } else {
    seg(ctx, [t.x1, t.y - 6, t.x1, t.y + 6]);
    seg(ctx, [t.x2, t.y - 6, t.x2, t.y + 6]);
  }
  ctx.restore();
}

/** The canvas element as the renderer uses it (an object with these fields stands in for it in tests). */
export interface LaneCanvasTarget {
  width: number;
  height: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
}

/**
 * One frame of the lane canvas: the whole backing store is cleared (always in
 * device pixels, from the identity transform — a clear under the previous
 * frame's drawing transform would leave part of the last picture on screen
 * after the lane view hides), then the scene is painted in drawing units
 * fitted and centred like the SVG's viewBox. Returns whether anything is on
 * the canvas.
 */
export function renderLaneCanvas(
  canvas: LaneCanvasTarget,
  ctx: LanePainter & Pick<CanvasRenderingContext2D, 'setTransform' | 'clearRect'>,
  scene: LaneScene | null,
  color: string,
  opacity: number,
  dpr: number,
  drawW: number,
  drawH: number,
): boolean {
  if (scene) {
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (cw < 1 || ch < 1) return false;
    const pw = Math.round(cw * dpr);
    const ph = Math.round(ch * dpr);
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!scene) return false;
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  const k = Math.min(cw / drawW, ch / drawH);
  ctx.setTransform(dpr * k, 0, 0, dpr * k, (dpr * (cw - drawW * k)) / 2, (dpr * (ch - drawH * k)) / 2);
  paintLane(ctx, scene, color, opacity);
  return true;
}
