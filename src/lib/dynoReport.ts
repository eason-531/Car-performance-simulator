import type { DynoPoint, DynoSheet } from '../physics/dyno';

/** Where a dyno run is measured: at the crank (an electric car's motor shafts) or at the wheels. */
export type DynoMeasure = 'crank' | 'wheel';

/** A value and where along the run it occurs (rpm, or km/h for an electric car's road-speed sweep). */
export interface AtX {
  value: number;
  x: number;
}

/** What a dyno printout states after a pull, for one car at one measuring point. */
export interface DynoReport {
  axis: DynoSheet['axis'];
  peakPower: AtX;
  peakTorque: AtX;
  /** Peak power at the other measuring point (wheel when measuring the crank, and the reverse). */
  otherPeakPowerPs: number;
  /** Share of crank (motor) power lost before the wheels, %. */
  drivetrainLossPct: number;
  /** Where power is at least 90 % of its peak. */
  powerBand: [number, number];
  /** Where torque is at least 95 % of its peak. */
  torquePlateau: [number, number];
  /** Mean power across the power band, PS. */
  powerBandMeanPs: number;
  /** Peak boost (gauge) and where; null without forced induction (or electric). */
  peakBoost: AtX | null;
  /** The run's start and end. */
  range: [number, number];
}

const sheetX = (axis: DynoSheet['axis'], p: DynoPoint) => (axis === 'speed' ? (p.speedKmh ?? 0) : p.rpm);

function peakOf(points: readonly DynoPoint[], xOf: (p: DynoPoint) => number, pick: (p: DynoPoint) => number): AtX {
  let best = points[0];
  for (const p of points) if (pick(p) > pick(best)) best = p;
  return { value: pick(best), x: xOf(best) };
}

/** The span (first to last x) where a value stays at or above a share of its peak. */
function spanAbove(points: readonly DynoPoint[], xOf: (p: DynoPoint) => number, pick: (p: DynoPoint) => number, share: number): [number, number] {
  const peak = Math.max(...points.map(pick));
  const inside = points.filter((p) => pick(p) >= peak * share - 1e-9);
  return [xOf(inside[0]), xOf(inside[inside.length - 1])];
}

/**
 * The printout of one car's run along a chart's axis: `chartAxis` is the sheet's own by default (rpm, or road speed
 * for an electric car); a chart mixing electric and combustion cars plots an electric car against its motor rpm.
 * The peaks are the sheet's own (the same figures and positions as the peak cards; on a plateau the sheet decides).
 */
export function dynoReport(sheet: DynoSheet, measure: DynoMeasure, chartAxis: DynoSheet['axis'] = sheet.axis): DynoReport {
  const pts = sheet.points;
  const axis = sheet.axis;
  const xOf = (p: DynoPoint) => sheetX(chartAxis, p);
  const speed = chartAxis === 'speed';
  const power = (p: DynoPoint) => (measure === 'crank' ? p.powerPs : p.wheelPowerPs);
  const torque = (p: DynoPoint) => (measure === 'crank' ? p.torqueNm : p.wheelTorqueNm);
  const band = spanAbove(pts, xOf, power, 0.9);
  const inBand = pts.filter((p) => xOf(p) >= band[0] && xOf(p) <= band[1]);
  const boost = peakOf(pts, xOf, (p) => p.boostBar);
  const powerX = speed ? (sheet.peakPowerKmh ?? 0) : sheet.peakPowerRpm;
  const torqueX = speed ? ((measure === 'wheel' ? sheet.peakWheelTorqueKmh : sheet.peakTorqueKmh) ?? 0) : sheet.peakTorqueRpm;
  return {
    axis,
    peakPower: { value: measure === 'crank' ? sheet.peakPowerPs : sheet.peakWheelPowerPs, x: powerX },
    peakTorque: { value: measure === 'crank' ? sheet.peakTorqueNm : sheet.peakWheelTorqueNm, x: torqueX },
    otherPeakPowerPs: measure === 'crank' ? sheet.peakWheelPowerPs : sheet.peakPowerPs,
    drivetrainLossPct: sheet.peakPowerPs > 0 ? (1 - sheet.peakWheelPowerPs / sheet.peakPowerPs) * 100 : 0,
    powerBand: band,
    torquePlateau: spanAbove(pts, xOf, torque, 0.95),
    powerBandMeanPs: inBand.reduce((a, p) => a + power(p), 0) / Math.max(1, inBand.length),
    peakBoost: axis === 'rpm' && boost.value > 0.02 ? boost : null,
    range: [xOf(pts[0]), xOf(pts[pts.length - 1])],
  };
}
