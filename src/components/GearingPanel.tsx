import { useId } from 'react';
import type { VehicleSpec } from '../data/types';
import { fmt, ordinalGear } from '../lib/format';
import type { SimVehicle } from '../physics/types';
import { drivenWheelRadiusM } from '../tuning/buildSimVehicle';
import {
  finalDriveBounds,
  finalDriveScale,
  gearRatioBounds,
  gearingKind,
  isStockGearing,
  speedAtRpmKmh,
  stockBlockedBy,
  stockFinalDrive,
  stockGearing,
  tunedFinalDrives,
  tunedGearRatios,
  withFinalDrive,
  withGearRatio,
  type GearingTuning,
} from '../tuning/gearing';
import { defaultTuning, type TuningConfig } from '../tuning/tuning';
import { Icon } from './Icon';
import { Button, Panel } from './ui';

/** Fine step of the − / + buttons. */
const FINE_STEP = 0.01;
const FINAL_DRIVE_PRESETS = [-10, -5, 0, 5, 10];

/**
 * Gear ratios and final drive (an electric car's reduction) on the Tuning page. Every change is saved with the
 * rest of the car's tune; each gear's range keeps its overall ratio clear of its neighbours, so the gears can
 * never end up out of order.
 */
export function GearingPanel({ spec, tuning, tunedVehicle, onChange }: {
  spec: VehicleSpec;
  tuning: TuningConfig;
  /** The tuned simulation model (for the automatic's full-throttle upshift points). */
  tunedVehicle: SimVehicle;
  onChange: (gearing: GearingTuning) => void;
}) {
  const g = tuning.gearing ?? stockGearing();
  const kind = gearingKind(spec);
  const t = spec.transmission;
  const ratios = tunedGearRatios(spec, g);
  const finals = tunedFinalDrives(spec, g);
  const stockFinals = t.finalDrive;
  const radius = drivenWheelRadiusM(spec, tuning);
  const stockRadius = drivenWheelRadiusM(spec, defaultTuning(spec));
  const rpm = spec.engine.revLimitRpm;
  const fdStock = stockFinalDrive(spec);
  const fd = g.finalDrive ?? fdStock;
  const fdBounds = finalDriveBounds(spec);
  const scale = finalDriveScale(spec, g);
  const pct = Math.round((scale - 1) * 1000) / 10;
  const shafts = [...new Set(stockFinals)];
  const fdLabel = kind === 'reduction' ? 'Reduction ratio' : 'Final drive';

  const fdHint =
    kind === 'reduction'
      ? `Stock ${fdStock.toFixed(2)}${spec.electric!.motors.length > 1 || spec.electric!.motors.some((m) => m.reductions.length > 1) ? ` (${reductionText(spec, 1)}${scale !== 1 ? ` → ${reductionText(spec, scale)}` : ''}; every motor scales together)` : ''}. Higher is shorter: more thrust, less top speed before the motors reach ${fmt(rpm)} rpm.`
      : `Stock ${fdStock.toFixed(3)}${shafts.length > 1 ? ` (output shafts ${shafts.map((f) => f.toFixed(3)).join(' / ')}${scale !== 1 ? ` → ${shafts.map((f) => (f * scale).toFixed(3)).join(' / ')}` : ''}, scaled together)` : ''}. Higher is shorter: ${kind === 'stepped' ? 'quicker through the gears, lower speed in each' : 'stronger acceleration, lower road speed at any engine speed'}.${spec.hybrid?.axleMotors?.length ? ' Axle motors keep their own reductions.' : ''}`;

  return (
    <Panel title="Gearing" subtitle={t.name}>
      <p className="help">
        {kind === 'stepped'
          ? `Change any gear or the final drive. Speeds are at the ${fmt(rpm)} rpm limit on the current tires; the full-throttle shift points and shift lights follow the new ratios.`
          : kind === 'final-drive'
            ? `${t.cvt?.simulatedSteps === false ? 'A power-split e-CVT has no gears to change' : "A CVT's steps are a shift program, not gears"}: only the final drive can be changed.`
            : 'An electric car has no gearbox to tune: the motor reduction can be changed. Simulated gears (N e-Shift) are unchanged.'}
      </p>
      <RatioControl
        label={fdLabel}
        value={fd}
        stock={fdStock}
        min={fdBounds.min}
        max={fdBounds.max}
        onChange={(v) => onChange(withFinalDrive(spec, g, v))}
        hint={fdHint}
        extra={pct !== 0 ? `${pct > 0 ? '+' : ''}${fmt(pct, 1)} %` : undefined}
      />
      <div className="chips" role="group" aria-label={`${fdLabel} presets`}>
        {FINAL_DRIVE_PRESETS.map((p) => {
          const target = p === 0 ? null : fdStock * (1 + p / 100);
          const active = p === 0 ? g.finalDrive === null : g.finalDrive !== null && Math.abs(g.finalDrive - target!) < 0.0015;
          return (
            <button key={p} type="button" className={`chip ${active ? 'is-active' : ''}`} aria-pressed={active} onClick={() => onChange(withFinalDrive(spec, g, target))}>
              {p === 0 ? 'Stock' : `${p > 0 ? 'Shorter +' : 'Taller −'}${Math.abs(p)} %`}
            </button>
          );
        })}
      </div>

      {kind === 'stepped' && (
        <div className="gearing__gears" role="group" aria-label="Gear ratios">
          {ratios.map((r, i) => {
            const b = gearRatioBounds(spec, g, i);
            const overall = r * finals[i];
            const kmh = speedAtRpmKmh(rpm, overall, radius);
            const stockKmh = speedAtRpmKmh(rpm, t.gearRatios[i] * stockFinals[i], stockRadius);
            const up = i < ratios.length - 1 ? tunedVehicle.transmission.wotUpshiftRpm[i] : null;
            const blocked = stockBlockedBy(spec, g, i);
            const blockedText =
              blocked === null
                ? undefined
                : `Stock ${t.gearRatios[i].toFixed(3)} would ${blocked > i ? 'fall below' : 'rise above'} ${ordinalGear(blocked + 1)} gear (${ratios[blocked].toFixed(3)}): change ${ordinalGear(blocked + 1)} first, or reset all gearing.`;
            return (
              <RatioControl
                key={i}
                label={`${ordinalGear(i + 1)} gear`}
                value={r}
                stock={t.gearRatios[i]}
                min={b.min}
                max={b.max}
                onChange={(v) => onChange(withGearRatio(spec, g, i, v))}
                resetBlocked={blockedText}
                hint={
                  <>
                    Overall {overall.toFixed(2)} · {fmt(kmh)} km/h{Math.round(kmh) !== Math.round(stockKmh) ? ` (stock ${fmt(stockKmh)})` : ''}
                    {up !== null && up !== undefined ? ` · full-throttle upshift ${fmt(Math.round(up / 10) * 10)} rpm` : ''}
                    {blockedText && Math.abs(r - t.gearRatios[i]) >= 0.0005 ? <span className="ratio__blocked"> · {blockedText}</span> : null}
                  </>
                }
              />
            );
          })}
        </div>
      )}
      {kind !== 'stepped' && (
        <p className="help">
          {kind === 'reduction'
            ? `The ${spec.electric!.motors.length > 1 ? 'primary motor reaches its' : "motor reaches its"} ${fmt(rpm)} rpm limit at ${speedText(finals, ratios, radius, rpm)} (stock ${speedText(stockFinals, t.gearRatios, stockRadius, rpm)}).`
            : `${t.cvt?.simulatedSteps === false ? 'Last reference point' : `Last step (${ordinalGear(ratios.length)})`}: ${fmt(speedAtRpmKmh(rpm, ratios[ratios.length - 1] * finals[ratios.length - 1], radius))} km/h at ${fmt(rpm)} rpm (stock ${fmt(speedAtRpmKmh(rpm, t.gearRatios[t.gearRatios.length - 1] * stockFinals[stockFinals.length - 1], stockRadius))}); first step ${fmt(speedAtRpmKmh(rpm, ratios[0] * finals[0], radius))} km/h.`}
        </p>
      )}
      {!isStockGearing(g) && (
        <div className="gearing__reset">
          <Button icon="reset" onClick={() => onChange(stockGearing())}>
            Reset gearing
          </Button>
        </div>
      )}
    </Panel>
  );
}

function reductionText(spec: VehicleSpec, k: number): string {
  return spec.electric!.motors.map((m) => `${m.axle} ${m.reductions.map((r) => (r * k).toFixed(2)).join(' / ')}`).join(', ');
}

function speedText(finals: readonly number[], ratios: readonly number[], radius: number, rpm: number): string {
  const top = Math.min(...ratios.map((r, i) => r * finals[i]));
  return `${fmt(speedAtRpmKmh(rpm, top, radius))} km/h`;
}

/** A ratio slider with fine − / + steps and a way back to stock. */
function RatioControl({ label, value, stock, min, max, onChange, hint, extra, resetBlocked }: {
  label: string;
  value: number;
  stock: number;
  min: number;
  max: number;
  onChange: (v: number | null) => void;
  hint?: React.ReactNode;
  extra?: string;
  /** Why the stock value cannot be restored right now (a neighbour is in the way); the reset is then disabled. */
  resetBlocked?: string;
}) {
  const id = useId();
  const modified = Math.abs(value - stock) >= 0.0005;
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 50;
  return (
    <div className="slider ratio">
      <div className="slider__head">
        <label htmlFor={id} className="slider__label">
          {label}
        </label>
        <span className="slider__value">
          {extra && <small className="ratio__extra">{extra}</small>}
          <button type="button" className="ratio__step" aria-label={`Lower ${label} ratio by ${FINE_STEP}`} disabled={value <= min + 1e-9} onClick={() => onChange(Math.max(min, value - FINE_STEP))}>
            −
          </button>
          <span className="ratio__value">{value.toFixed(3)}</span>
          <button type="button" className="ratio__step" aria-label={`Raise ${label} ratio by ${FINE_STEP}`} disabled={value >= max - 1e-9} onClick={() => onChange(Math.min(max, value + FINE_STEP))}>
            +
          </button>
          {modified && (
            <button
              type="button"
              className="slider__reset"
              onClick={() => onChange(null)}
              disabled={!!resetBlocked}
              title={resetBlocked ?? 'Back to stock'}
              aria-label={resetBlocked ? `Reset ${label} to stock (unavailable: ${resetBlocked})` : `Reset ${label} to stock`}
            >
              <Icon name="reset" size={16} />
            </button>
          )}
        </span>
      </div>
      <input
        id={id}
        type="range"
        className="slider__input"
        min={min}
        max={max}
        step={0.001}
        value={value}
        aria-valuetext={value.toFixed(3)}
        style={{ '--pct': `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <div className="slider__hint">{hint}</div>}
    </div>
  );
}
