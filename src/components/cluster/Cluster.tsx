import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { LeadView, TrafficCarView } from '../../assist/liveDrive';
import { STATUS } from '../../lib/colors';
import { H, W, pointAt, subPath } from './geometry';
import { LAYOUT_COUNT, layoutAt, type Box, type LayoutGeo, type ScaleGeo, type Spot } from './layouts';
import { beginDrag, createMotion, dragTo, goTo, jump, mod, release, sample, settle, step, type MotionState } from './motion';

export interface ScaleData {
  min: number;
  max: number;
  majorStep: number;
  minorPerMajor: number;
  value: number;
  /** Fill from here instead of `min` (boost: 0). */
  origin?: number;
  zones?: readonly { from: number; to: number; color: string }[];
  format: (v: number) => string;
  ariaLabel: string;
  ariaValueText: string;
}

export interface ClusterLight {
  id: string;
  label: string;
  on: boolean;
  tone: 'warning' | 'critical' | 'good';
  title: string;
}

export interface ClusterData {
  color: string;
  speedKmh: number;
  speed: ScaleData;
  /** Engine (or simulated) rpm ×1000, or motor power on an electric car. */
  drive: ScaleData & { text: string };
  /** Boost, or the other electric reading. */
  aux: ScaleData & { text: string };
  gear: { mode: string; value: string; shifting: boolean };
  shift: { rpm: number; shiftRpm: number } | null;
  lights: readonly ClusterLight[];
  assist: { text: string; tone: 'off' | 'good' | 'warning' | 'critical' };
  set: { kmh: number | null; label: string; active: boolean };
  acc: {
    lead: LeadView | null;
    lat: number;
    cars: readonly TrafficCarView[];
    /** Selected target at the current speed and the target in force (they differ while a new choice blends in), m. */
    selectedM: number;
    targetM: number;
    policy: string;
    following: boolean;
    trafficOn: boolean;
  };
  telemetry: readonly { label: string; value: string }[];
}

const TONE: Record<ClusterData['assist']['tone'], string> = { off: 'var(--text-muted)', good: 'var(--good-text)', warning: 'var(--warning)', critical: 'var(--critical-text)' };

function usePrefersReducedMotion(): boolean {
  const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const [reduced, setReduced] = useState(() => query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const on = () => setReduced(query.matches);
    query.addEventListener?.('change', on);
    return () => query.removeEventListener?.('change', on);
  }, [query]);
  return reduced;
}

const frac = (d: Pick<ScaleData, 'min' | 'max'>, v: number) => (Math.min(d.max, Math.max(d.min, v)) - d.min) / (d.max - d.min);
const f1 = (v: number) => v.toFixed(1);

type StaticScale = Pick<ScaleData, 'min' | 'max' | 'majorStep' | 'minorPerMajor' | 'zones' | 'format'>;

/** Ticks, labels, track and zones: re-rendered only while the layout changes (memoised on the geometry and scale). */
const ScaleStaticMemo = memo(function ScaleStatic({ g, min, max, majorStep, minorPerMajor, zones, format }: { g: ScaleGeo } & StaticScale) {
  const d: StaticScale = { min, max, majorStep, minorPerMajor, zones, format };
  if (g.opacity < 0.01) return null;
  const nodes: ReactNode[] = [];
  const majors = Math.round((d.max - d.min) / d.majorStep);
  const side = g.side;
  for (let i = 0; i <= majors; i++) {
    const v = d.min + i * d.majorStep;
    const p = pointAt(g.pts, frac(d, v));
    const nx = p.nx * side;
    const ny = p.ny * side;
    const zone = d.zones?.find((z) => v >= z.from - 1e-9 && v <= z.to + 1e-9);
    if (g.tick > 0.5) {
      nodes.push(
        <line key={`M${i}`} x1={f1(p.x + nx * g.tickOffset)} y1={f1(p.y + ny * g.tickOffset)} x2={f1(p.x + nx * (g.tickOffset + g.tick))} y2={f1(p.y + ny * (g.tickOffset + g.tick))} className="cluster__tick cluster__tick--major" style={zone ? { stroke: zone.color } : undefined} />,
      );
    }
    if (g.labelOpacity > 0.02) {
      nodes.push(
        <text key={`L${i}`} x={f1(p.x + nx * g.label)} y={f1(p.y + ny * g.label)} fontSize={f1(g.labelSize)} opacity={g.labelOpacity} className="cluster__ticklabel" textAnchor="middle" dominantBaseline="central" style={zone ? { fill: zone.color } : undefined}>
          {d.format(v)}
        </text>,
      );
    }
    if (i < majors && g.tick > 0.5) {
      for (let j = 1; j < d.minorPerMajor; j++) {
        const mv = v + (j * d.majorStep) / d.minorPerMajor;
        const q = pointAt(g.pts, frac(d, mv));
        const mx = q.nx * side;
        const my = q.ny * side;
        const len = g.tick * 0.5;
        nodes.push(<line key={`m${i}-${j}`} x1={f1(q.x + mx * g.tickOffset)} y1={f1(q.y + my * g.tickOffset)} x2={f1(q.x + mx * (g.tickOffset + len))} y2={f1(q.y + my * (g.tickOffset + len))} className="cluster__tick" />);
      }
    }
  }
  return (
    <g opacity={g.opacity}>
      <path d={subPath(g.pts, 0, 1)} className="cluster__track" strokeWidth={f1(g.track)} />
      {d.zones?.map((z, i) => <path key={i} d={subPath(g.pts, frac(d, z.from), frac(d, z.to))} className="cluster__zone" strokeWidth={f1(g.track + 1)} style={{ stroke: z.color }} />)}
      {nodes}
    </g>
  );
});

function ScaleStatic({ g, d }: { g: ScaleGeo; d: ScaleData }) {
  return <ScaleStaticMemo g={g} min={d.min} max={d.max} majorStep={d.majorStep} minorPerMajor={d.minorPerMajor} zones={d.zones} format={d.format} />;
}

/** The live parts of a scale: value fill and needle. */
function ScaleLive({ g, d, color }: { g: ScaleGeo; d: ScaleData; color: string }) {
  if (g.opacity < 0.01) return null;
  const f = frac(d, d.value);
  const p = pointAt(g.pts, f);
  const nx = p.nx * g.side;
  const ny = p.ny * g.side;
  const tx = p.x + nx * g.needleInset;
  const ty = p.y + ny * g.needleInset;
  const bx = tx + nx * g.needleLen;
  const by = ty + ny * g.needleLen;
  return (
    <g opacity={g.opacity}>
      <path d={subPath(g.pts, frac(d, d.origin ?? d.min), f)} className="cluster__value" strokeWidth={f1(g.value)} style={{ stroke: color }} />
      {g.needleOpacity > 0.01 && (
        <g opacity={g.needleOpacity}>
          <line x1={f1(tx)} y1={f1(ty)} x2={f1(bx)} y2={f1(by)} className="cluster__needle" strokeWidth={f1(g.needleWidth)} />
          {g.hub > 0.5 && <circle cx={f1(bx)} cy={f1(by)} r={f1(g.hub)} className="cluster__hub" />}
        </g>
      )}
    </g>
  );
}

function T({ s, className = '', children, fill }: { s: Spot; className?: string; children: ReactNode; fill?: string }) {
  if (s.opacity < 0.01) return null;
  return (
    <text x={f1(s.x)} y={f1(s.y)} fontSize={f1(s.size)} opacity={s.opacity} textAnchor="middle" className={`cluster__text ${className}`} style={fill ? { fill } : undefined}>
      {children}
    </text>
  );
}

function Lights({ s, lights }: { s: Spot; lights: readonly ClusterLight[] }) {
  if (s.opacity < 0.01 || lights.length === 0) return null;
  const w = 62;
  const gap = 6;
  const total = lights.length * w + (lights.length - 1) * gap;
  return (
    <g opacity={s.opacity} transform={`translate(${f1(s.x)} ${f1(s.y)}) scale(${s.size.toFixed(3)}) translate(${-total / 2} -13)`}>
      {lights.map((l, i) => (
        <g key={l.id} transform={`translate(${i * (w + gap)} 0)`} className={`cluster__light ${l.on ? `is-on cluster__light--${l.tone}` : ''}`}>
          <rect width={w} height={26} rx={7} />
          <text x={w / 2} y={18} textAnchor="middle">
            {l.label}
          </text>
        </g>
      ))}
    </g>
  );
}

const LEDS = 10;
function ShiftRow({ s, shift }: { s: Spot; shift: ClusterData['shift'] }) {
  if (!shift || s.opacity < 0.01) return null;
  const start = shift.shiftRpm - 1800;
  const lit = Math.max(0, Math.min(LEDS, Math.floor(((shift.rpm - start) / (shift.shiftRpm - start)) * LEDS)));
  const flash = shift.rpm >= shift.shiftRpm - 30;
  const cell = s.size / LEDS;
  return (
    <g opacity={s.opacity} className={`cluster__shift ${flash ? 'is-flashing' : ''}`} transform={`translate(${f1(s.x - s.size / 2)} ${f1(s.y - 4)})`}>
      {Array.from({ length: LEDS }, (_, i) => {
        const color = i < 4 ? STATUS.good : i < 7 ? STATUS.warning : STATUS.critical;
        const on = flash || i < lit;
        return <rect key={i} x={f1(i * cell + 2)} width={f1(cell - 4)} height={8} rx={4} style={on ? { fill: flash ? STATUS.critical : color } : undefined} className="cluster__led" />;
      })}
    </g>
  );
}

/** Lane and lead-car view: the player's lane ahead in perspective, the lead, the selected target and the measured gap. */
function LaneView({ b, acc, color }: { b: Box; acc: ClusterData['acc']; color: string }) {
  if (b.opacity < 0.01) return null;
  const top = b.y - b.h / 2 + 30;
  const bottom = b.y + b.h / 2 - 34;
  // Mild perspective: near gaps get room, far ones compress towards the horizon.
  const DMAX = 130;
  const z = (d: number) => Math.pow(Math.min(1, Math.max(0, d) / DMAX), 0.75);
  const y = (d: number) => bottom - (bottom - top) * z(d);
  const laneW = b.w / 3.1;
  const sc = (d: number) => 1 - 0.78 * z(d);
  const x = (lat: number, d: number) => b.x + (lat - acc.lat) * laneW * sc(d);
  const lines: ReactNode[] = [];
  for (const edge of [-0.5, 0.5, 1.5, 2.5]) {
    const outer = edge === -0.5 || edge === 2.5;
    lines.push(<line key={edge} x1={f1(x(edge, 0))} y1={f1(y(0))} x2={f1(x(edge, DMAX))} y2={f1(y(DMAX))} className={outer ? 'cluster__lane-edge' : 'cluster__lane-line'} />);
  }
  const lane = Math.round(acc.lat);
  const lead = acc.lead;
  const car = (lat: number, d: number, cls: string, key: string | number, fill?: string) => {
    const s = sc(d);
    const w = laneW * 0.56 * s;
    const h = 34 * s;
    return <rect key={key} x={f1(x(lat, d) - w / 2)} y={f1(y(d) - h)} width={f1(w)} height={f1(h)} rx={f1(6 * s)} className={cls} style={fill ? { fill } : undefined} />;
  };
  const others = acc.cars.filter((c) => !c.isLead && c.dx - c.lengthM > 0 && c.dx - c.lengthM < DMAX);
  const tY = y(acc.targetM);
  const ownTop = y(0);
  return (
    <g opacity={b.opacity}>
      <defs>
        <clipPath id="cluster-lane-clip">
          <rect x={f1(b.x - b.w / 2)} y={f1(b.y - b.h / 2)} width={f1(b.w)} height={f1(b.h)} />
        </clipPath>
      </defs>
      <g clipPath="url(#cluster-lane-clip)">
        <path d={`M${f1(x(lane - 0.5, 0))} ${f1(y(0))}L${f1(x(lane - 0.5, DMAX))} ${f1(y(DMAX))}L${f1(x(lane + 0.5, DMAX))} ${f1(y(DMAX))}L${f1(x(lane + 0.5, 0))} ${f1(y(0))}Z`} className="cluster__lane-own" />
        {lines}
        {others.map((c) => car(c.lat, c.dx - c.lengthM, 'cluster__car cluster__car--other', c.id))}
        {lead && lead.gapM > 0 && (
          <path
            d={`M${f1(x(acc.lat - 0.28, 0))} ${f1(ownTop)}L${f1(x(acc.lat - 0.28, Math.min(lead.gapM, DMAX)))} ${f1(y(Math.min(lead.gapM, DMAX)))}L${f1(x(acc.lat + 0.28, Math.min(lead.gapM, DMAX)))} ${f1(y(Math.min(lead.gapM, DMAX)))}L${f1(x(acc.lat + 0.28, 0))} ${f1(ownTop)}Z`}
            className={`cluster__gap-band ${lead.gapM < acc.targetM * 0.8 ? 'is-short' : ''}`}
          />
        )}
        {acc.targetM <= DMAX && (
          <g className={`cluster__target ${acc.following ? 'is-active' : ''}`}>
            <line x1={f1(x(acc.lat - 0.5, acc.targetM))} y1={f1(tY)} x2={f1(x(acc.lat + 0.5, acc.targetM))} y2={f1(tY)} />
            <line x1={f1(x(acc.lat - 0.5, acc.targetM))} y1={f1(tY - 6)} x2={f1(x(acc.lat - 0.5, acc.targetM))} y2={f1(tY + 6)} />
            <line x1={f1(x(acc.lat + 0.5, acc.targetM))} y1={f1(tY - 6)} x2={f1(x(acc.lat + 0.5, acc.targetM))} y2={f1(tY + 6)} />
          </g>
        )}
        {lead && lead.gapM > -2 && lead.gapM < DMAX && car(acc.cars.find((c) => c.isLead)?.lat ?? acc.lat, Math.max(0, lead.gapM), `cluster__car cluster__car--lead ${lead.cutIn ? 'is-cutin' : ''}`, 'lead')}
        {car(acc.lat, -3, 'cluster__car cluster__car--own', 'own', color)}
      </g>
      {!lead && (
        <text x={f1(b.x)} y={f1(top - 12)} textAnchor="middle" className="cluster__lane-note" fontSize={15}>
          {acc.trafficOn ? 'Lane clear' : 'Traffic off'}
        </text>
      )}
      {lead && lead.gapM >= DMAX && (
        <text x={f1(b.x)} y={f1(top - 12)} textAnchor="middle" className="cluster__lane-note" fontSize={15}>
          Lead {Math.round(lead.gapM)} m ahead
        </text>
      )}
    </g>
  );
}

function Telemetry({ s, rows }: { s: Spot; rows: ClusterData['telemetry'] }) {
  if (s.opacity < 0.01) return null;
  return (
    <g opacity={s.opacity}>
      {rows.map((r, i) => (
        <text key={r.label} x={f1(s.x)} y={f1(s.y + i * s.size * 2.6)} fontSize={f1(s.size)} textAnchor="middle" className="cluster__telemetry">
          <tspan className="cluster__telemetry-label">{r.label} </tspan>
          <tspan className="cluster__telemetry-value">{r.value}</tspan>
        </text>
      ))}
    </g>
  );
}

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
function boxStyle(b: Box): CSSProperties {
  return { left: pct(b.x - b.w / 2, W), top: pct(b.y - b.h / 2, H), width: pct(b.w, W), height: pct(b.h, H), opacity: b.opacity, visibility: b.opacity < 0.02 ? 'hidden' : undefined, pointerEvents: b.opacity < 0.6 ? 'none' : undefined };
}

/** Event time on the animation clock (performance.now / rAF timestamps). */
function eventTime(e: { timeStamp: number }): number {
  const now = performance.now();
  return Math.abs(e.timeStamp - now) < 10_000 ? e.timeStamp : now;
}

/**
 * The Live Drive instrument cluster: five layouts the driver switches by
 * swiping the cluster sideways (or with the small buttons under it). The
 * switch is one cluster transforming: shared readouts glide to their new
 * places while scales reshape and needles settle, values stay live, and the
 * motion is timed by animation timestamps (see motion.ts).
 */
export function Cluster({
  data,
  layout,
  onLayoutChange,
  gapSelector,
  overlay,
}: {
  data: ClusterData;
  layout: number;
  onLayoutChange: (index: number) => void;
  /** The gap buttons shown on the adaptive cruise layout (`tabbable` while that layout is shown). */
  gapSelector: (tabbable: boolean) => ReactNode;
  /** Messages over the cluster (refused shifts and the like). */
  overlay?: ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  const motion = useRef<MotionState>(createMotion(layout));
  const [pos, setPos] = useState(layout);
  const [fadeFrom, setFadeFrom] = useState<number | null>(null);
  const [fade, setFade] = useState(1);
  const raf = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
  const suppressClick = useRef(false);
  const changeRef = useRef(onLayoutChange);
  useEffect(() => {
    changeRef.current = onLayoutChange;
  });
  const reported = useRef(layout);
  // The layout the cluster is heading to (dots, saved choice); rendered from state, not only from the motion ref.
  const [target, setTarget] = useState(layout);

  const report = useCallback((m: MotionState) => {
    const idx = mod(m.target, LAYOUT_COUNT);
    setTarget(idx);
    if (idx !== reported.current) {
      reported.current = idx;
      changeRef.current(idx);
    }
  }, []);

  const run = useCallback(() => {
    if (raf.current) return;
    const frame = (ts: number) => {
      raf.current = 0;
      const m = motion.current;
      const s = sample(m, ts);
      setPos(s.pos);
      if (m.phase === 'spring' && s.settled) {
        motion.current = settle(m);
        return;
      }
      if (m.phase !== 'idle') raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
  }, []);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // Reduced motion: an instant change, eased in by a short fade (opacity only), timed by the same clock.
  useEffect(() => {
    if (fadeFrom === null) return;
    let id = 0;
    const tick = (ts: number) => {
      const k = Math.min(1, Math.max(0, (ts - fadeFrom) / 160));
      setFade(0.35 + 0.65 * k);
      if (k < 1) id = requestAnimationFrame(tick);
      else setFadeFrom(null);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [fadeFrom]);

  const apply = useCallback(
    (next: MotionState, now: number) => {
      if (reduced && next.phase === 'spring') {
        const changed = mod(next.target, LAYOUT_COUNT) !== mod(Math.round(sample(motion.current, now).pos), LAYOUT_COUNT);
        motion.current = jump(next, next.target);
        setPos(next.target);
        if (changed) setFadeFrom(now);
      } else {
        motion.current = next;
        setPos(sample(next, now).pos);
        if (next.phase !== 'idle') run();
      }
      report(motion.current);
    },
    [reduced, run, report],
  );

  const cancelDrag = useCallback(() => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.dragging) apply(release(motion.current, performance.now(), true), performance.now());
  }, [apply]);
  useEffect(() => {
    window.addEventListener('blur', cancelDrag);
    return () => window.removeEventListener('blur', cancelDrag);
  }, [cancelDrag]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (gesture.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false };
    suppressClick.current = false;
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    const now = eventTime(e);
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.dragging) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > 1.2 * Math.abs(dy)) {
        g.dragging = true;
        suppressClick.current = true;
        stageRef.current?.setPointerCapture?.(e.pointerId);
        // (A stage not laid out yet reports no width: use a typical one rather than an infinite drag scale.)
        const measured = stageRef.current?.getBoundingClientRect().width ?? 0;
        const width = measured > 50 ? measured : 800;
        motion.current = beginDrag(motion.current, now, e.clientX, width);
        cancelAnimationFrame(raf.current);
        raf.current = 0;
      } else if (Math.abs(dy) > 10) {
        // Vertical: the page scrolls (touch-action: pan-y); this is not a swipe.
        gesture.current = null;
      }
      return;
    }
    motion.current = dragTo(motion.current, now, e.clientX);
    // Reduced motion: the cluster stays put while dragging; the dots show where it will go.
    if (!reduced) setPos(motion.current.dragPos);
  };
  const end = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    gesture.current = null;
    if (!g.dragging) return;
    const now = eventTime(e);
    apply(release(motion.current, now, cancelled), now);
  };
  const onClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    // A swipe that started on a button is a swipe, not a press.
    if (suppressClick.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick.current = false;
    }
  };

  const press = (fn: (m: MotionState, now: number) => MotionState) => {
    const now = performance.now();
    apply(fn(motion.current, now), now);
  };

  const g: LayoutGeo = useMemo(() => layoutAt(pos), [pos]);
  const showIndex = mod(Math.round(pos), LAYOUT_COUNT);
  const accShown = g.gapSel.opacity > 0.6;
  const d = data;
  const t = g.text;
  const set = d.set;

  return (
    <section className="cluster panel" aria-label="Instrument cluster" data-layout={showIndex} data-target={target} data-pos={pos.toFixed(4)}>
      <div
        className="cluster__stage"
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => end(e, false)}
        onPointerCancel={(e) => end(e, true)}
        // Only the stage's own capture: taking capture from a touched child (touch pointers start captured to
        // their target) makes that child report a loss that bubbles here, and it is not a cancel.
        onLostPointerCapture={(e) => {
          if (e.target === e.currentTarget) end(e, true);
        }}
        onClickCapture={onClickCapture}
        style={fade < 1 ? { opacity: fade } : undefined}
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="cluster__svg" aria-hidden="true">
          {g.screen.opacity > 0.01 && <rect x={f1(g.screen.x - g.screen.w / 2)} y={f1(g.screen.y - g.screen.h / 2)} width={f1(g.screen.w)} height={f1(g.screen.h)} rx={f1(g.screen.r)} opacity={g.screen.opacity} className="cluster__screen" />}
          <LaneView b={g.lane} acc={d.acc} color={d.color} />
          <ScaleStatic g={g.speed} d={d.speed} />
          <ScaleStatic g={g.drive} d={d.drive} />
          <ScaleStatic g={g.aux} d={d.aux} />
          <ScaleLive g={g.speed} d={d.speed} color={d.color} />
          <ScaleLive g={g.drive} d={d.drive} color={d.color} />
          <ScaleLive g={g.aux} d={d.aux} color={d.color} />
          <ShiftRow s={g.shift} shift={d.shift} />
          <Lights s={g.warnings} lights={d.lights} />
          <Telemetry s={g.telemetry} rows={d.telemetry} />
          <T s={t.speed} className="cluster__speed">
            {Math.round(d.speedKmh)}
          </T>
          <T s={t.unit} className="cluster__unit">
            km/h
          </T>
          <T s={t.mode} className="cluster__mode readout__mode">
            {d.gear.mode}
          </T>
          <T s={t.gear} className={`cluster__gear readout__gear ${d.gear.shifting ? 'is-shifting' : ''}`}>
            {d.gear.value}
          </T>
          <T s={t.drive} className="cluster__sub">
            {d.drive.text}
          </T>
          <T s={t.aux} className="cluster__sub">
            {d.aux.text}
          </T>
          <T s={t.assist} className="cluster__assist" fill={TONE[d.assist.tone]}>
            {d.assist.text}
          </T>
          <T s={t.setLabel} className="cluster__set-label">
            {set.label}
          </T>
          <T s={t.set} className={`cluster__set ${set.active ? 'is-active' : ''}`}>
            {set.kmh === null ? '– – –' : set.kmh}
          </T>
          <T s={t.lead} className="cluster__lead">
            {d.acc.lead ? `Lead ${Math.round(Math.max(0, d.acc.lead.gapM))} m${d.acc.lead.timeGapS !== null ? ` · ${d.acc.lead.timeGapS.toFixed(1)} s` : ''}` : 'No lead'}
          </T>
          <T s={t.target} className="cluster__target-text">
            {`Target ${Math.round(d.acc.selectedM)} m · ${d.acc.policy}`}
          </T>
        </svg>
        <div className="cluster__gapsel" style={boxStyle(g.gapSel)} aria-hidden={!accShown} inert={!accShown}>
          {gapSelector(accShown)}
        </div>
        {overlay}
      </div>
      <nav className="cluster__nav" aria-label="Cluster layouts">
        <button type="button" className="cluster__nav-btn" aria-label="Previous cluster layout" onClick={() => press((m, now) => step(m, now, -1))}>
          ‹
        </button>
        {Array.from({ length: LAYOUT_COUNT }, (_, i) => (
          <button key={i} type="button" className={`cluster__dot ${i === target ? 'is-active' : ''}`} aria-label={`Cluster layout ${i + 1} of ${LAYOUT_COUNT}`} aria-current={i === target ? 'true' : undefined} onClick={() => press((m, now) => goTo(m, now, i, LAYOUT_COUNT))} />
        ))}
        <button type="button" className="cluster__nav-btn" aria-label="Next cluster layout" onClick={() => press((m, now) => step(m, now, 1))}>
          ›
        </button>
      </nav>
      {/* Screen readers: the same readings as meters, the lights and the assist state. */}
      <div className="visually-hidden">
        {[d.speed, d.drive, d.aux].map((s) => (
          <div key={s.ariaLabel} role="meter" aria-label={s.ariaLabel} aria-valuenow={s.value} aria-valuemin={s.min} aria-valuemax={s.max} aria-valuetext={s.ariaValueText} />
        ))}
        <ul aria-label="Warning lights">
          {d.lights.map((l) => (
            <li key={l.id} aria-label={`${l.title}: ${l.on ? 'on' : 'off'}`}>
              {l.label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
