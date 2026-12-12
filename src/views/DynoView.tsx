import { useMemo, useState } from 'react';
import { LineChart, type ChartPeak, type ChartSeries } from '../components/LineChart';
import { Button, Panel, Segmented, Swatch, Toggle } from '../components/ui';
import { usePlayback } from '../hooks/usePlayback';
import { assignSeries } from '../lib/colors';
import { getVehicle } from '../data/vehicles';
import { CarPickerDialog } from '../components/catalog/CarPicker';
import { Icon } from '../components/Icon';
import { fmt } from '../lib/format';
import { dynoReport, type DynoReport } from '../lib/dynoReport';
import { computeDyno, type DynoSheet } from '../physics/dyno';
import { useApp } from '../state/AppState';
import { DYNO_MAX_CARS } from '../storage/settings';
import { isStock } from '../tuning/tuning';

type Measure = 'crank' | 'wheel';

interface DynoEntry {
  key: string;
  label: string;
  short: string;
  color: string;
  dashed: boolean;
  sheet: DynoSheet;
  massKg: number;
}

const PULL_SECONDS = 3.2;

export function DynoView() {
  const app = useApp();
  // Cars, stock overlay, measuring point and table view are saved with the settings.
  const dyno = app.settings.dyno;
  const selected = dyno.cars;
  const setSelected = (next: (s: string[]) => string[]) => app.setDyno({ cars: next(selected) });
  const [picking, setPicking] = useState(false);
  const showStock = dyno.showStock;
  const setShowStock = (v: boolean) => app.setDyno({ showStock: v });
  const measure: Measure = dyno.measure;
  const setMeasure = (v: Measure) => app.setDyno({ measure: v });
  const showTable = dyno.table;
  const setShowTable = (v: boolean) => app.setDyno({ table: v });
  const [hoverX, setHoverX] = useState<number | null>(null);
  const pull = usePlayback(PULL_SECONDS, 1);
  /** Completed pulls: each one replays the reveal of the printout (peak markers and the dyno sheet). */
  const [pulls, setPulls] = useState(0);
  const pulling = pull.playing;

  const entries = useMemo<DynoEntry[]>(() => {
    const out: DynoEntry[] = [];
    const styles = assignSeries(selected.map((id) => ({ key: id, vehicleId: id, homeSlot: getVehicle(id).colorSlot })));
    for (const id of selected) {
      const spec = getVehicle(id);
      const color = styles.get(id)!.color;
      const tuning = app.tuningFor(spec.id);
      const stock = isStock(spec, tuning);
      const current = app.simVehicle(spec.id);
      const variant = [
        tuning.ecuStage === 'stage1' ? 'Stage 1' : null,
        tuning.powerAdjustPct ? `${tuning.powerAdjustPct > 0 ? '+' : ''}${tuning.powerAdjustPct} %` : null,
      ]
        .filter(Boolean)
        .join(' ');
      const tag = stock ? null : variant || 'Modified';
      out.push({
        key: `${spec.id}:current`,
        label: tag ? `${spec.shortName} · ${tag}` : spec.shortName,
        short: tag ? `${spec.make} · ${tag}` : spec.make,
        color,
        dashed: false,
        sheet: computeDyno(current),
        massKg: current.massKg,
      });
      if (showStock && !stock) {
        const sv = app.simVehicle(spec.id, 'stock');
        out.push({
          key: `${spec.id}:stock`,
          label: `${spec.shortName} · Stock`,
          short: `${spec.make} · Stock`,
          color,
          dashed: true,
          sheet: computeDyno(sv),
          massKg: sv.massKg,
        });
      }
    }
    return out;
  }, [app, selected, showStock]);

  // Electric cars are measured over road speed; when every car on the dyno is
  // electric the chart uses km/h, otherwise their curves follow motor rpm.
  const speedAxis = entries.length > 0 && entries.every((e) => e.sheet.axis === 'speed');
  const xOf = (p: DynoSheet['points'][number]) => (speedAxis ? (p.speedKmh ?? 0) : p.rpm);
  const xMin = speedAxis ? 0 : 1000;
  const xMaxRaw = Math.max(speedAxis ? 100 : 7000, ...entries.map((e) => xOf(e.sheet.points[e.sheet.points.length - 1])));
  const xStep = speedAxis ? 20 : 500;
  const xDomain = [xMin, Math.ceil(xMaxRaw / xStep) * xStep] as const;
  const xLabel = speedAxis ? 'km/h' : 'rpm';
  const mixedEv = !speedAxis && entries.some((e) => e.sheet.axis === 'speed');
  const anyEv = speedAxis || mixedEv;
  // Motor-side and wheel-side quantities are labelled by basis: electric "crank" figures are motor shaft
  // figures, and electric wheel torque is taken at the wheels (through each motor's reduction).
  const sourceLabel = speedAxis ? 'Motor' : mixedEv ? 'Crank / motor' : 'Crank';
  const powerTitle = measure === 'crank' ? `Power (${sourceLabel.toLowerCase()})` : 'Power (wheel)';
  const torqueTitle =
    measure === 'crank'
      ? speedAxis
        ? 'Torque (motor shafts, summed)'
        : mixedEv
          ? 'Torque (crank / motor shafts)'
          : 'Torque (crank)'
      : speedAxis
        ? 'Torque (at the wheels)'
        : mixedEv
          ? 'Torque (wheel — bases differ)'
          : 'Torque (wheel-equivalent)';
  const torqueSubtitle =
    measure === 'crank'
      ? speedAxis
        ? 'Sum of the motor torques at their shafts'
        : mixedEv
          ? 'Petrol: crank torque · electric: motor shaft torques, summed'
          : undefined
      : speedAxis
        ? 'Each motor’s torque × its reduction × efficiency, summed over the axles'
        : mixedEv
          ? 'Petrol: crank torque × efficiency (wheel-equivalent) · electric: at the wheels, through the reductions — not comparable'
          : 'Crank torque × drivetrain efficiency, at engine rpm';
  const torqueUnit = (e: DynoEntry) => (e.sheet.axis === 'speed' ? (measure === 'crank' ? 'Nm motors' : 'Nm at wheels') : 'Nm');
  const revealX = pull.time !== null ? xMin + (pull.time / PULL_SECONDS) * (xDomain[1] - xMin) : undefined;
  const xUnit = speedAxis ? 'km/h' : 'rpm';
  // The printout of every run on the chart's axis, at the chosen measuring point.
  const reports = entries.map((e) => dynoReport(e.sheet, measure, speedAxis ? 'speed' : 'rpm'));
  /** During a pull: the run's latest reading at the sweep (the dyno's live display). */
  const liveAt = (e: DynoEntry) => {
    if (revealX === undefined) return null;
    let last: DynoSheet['points'][number] | null = null;
    for (const p of e.sheet.points) if (xOf(p) <= revealX) last = p;
    return last;
  };
  const peakLabelX = (x: number) => (speedAxis ? `${fmt(x)} km/h` : fmt(x));
  /** Peak markers revealed when a pull ends (also shown before any pull): the current tune of each car. */
  const peaksOf = (kind: 'power' | 'torque' | 'boost'): ChartPeak[] =>
    pulling
      ? []
      : entries.flatMap((e, i) => {
          if (e.dashed) return [];
          const r = reports[i];
          if (kind === 'power') return [{ x: r.peakPower.x, y: r.peakPower.value, color: e.color, label: `${fmt(r.peakPower.value)} PS @ ${peakLabelX(r.peakPower.x)}` }];
          if (kind === 'torque') return [{ x: r.peakTorque.x, y: r.peakTorque.value, color: e.color, label: `${fmt(r.peakTorque.value)} Nm @ ${peakLabelX(r.peakTorque.x)}` }];
          return r.peakBoost ? [{ x: r.peakBoost.x, y: r.peakBoost.value, color: e.color, label: `${fmt(r.peakBoost.value, 2)} bar @ ${peakLabelX(r.peakBoost.x)}` }] : [];
        });

  const mk = (pick: (p: DynoSheet['points'][number]) => number): ChartSeries[] =>
    entries.map((e) => ({
      id: e.key,
      label: e.label,
      shortLabel: e.short,
      color: e.color,
      dashed: e.dashed,
      points: e.sheet.points.map((p) => ({ x: xOf(p), y: pick(p) })),
    }));
  const powerSeries = mk((p) => (measure === 'crank' ? p.powerPs : p.wheelPowerPs));
  const torqueSeries = mk((p) => (measure === 'crank' ? p.torqueNm : p.wheelTorqueNm));
  const boostSeries = mk((p) => p.boostBar);

  const MAX_CARS = DYNO_MAX_CARS;
  const removeCar = (id: string) => setSelected((s) => s.filter((x) => x !== id));

  const rpmFmt = (v: number) => fmt(v);
  const tableRpms: number[] = [];
  for (let r = speedAxis ? 20 : 1500; r <= xDomain[1]; r += xStep) tableRpms.push(r);
  const nearest = (pts: DynoSheet['points'], x: number) =>
    speedAxis ? pts.find((q) => Math.abs((q.speedKmh ?? -1) - x) < 1e-6) : pts.find((q) => q.rpm === x);

  return (
    <div className="view dyno">
      <div className="view__bar">
        <div className="dyno__vehicles" aria-label="Cars on the dyno">
          {selected.map((id) => {
            const v = getVehicle(id);
            const color = entries.find((e) => e.key === `${id}:current`)?.color;
            return (
              <span key={id} className="dyno-chip">
                <span className="vehicle-dot" style={{ background: color }} />
                {v.shortName}
                <button type="button" className="dyno-chip__x" onClick={() => removeCar(id)} aria-label={`Remove ${v.shortName} from the dyno`}>
                  <Icon name="close" size={16} />
                </button>
              </span>
            );
          })}
          {selected.length < MAX_CARS && (
            <Button icon="plus" onClick={() => setPicking(true)}>
              Add car
            </Button>
          )}
        </div>
        <div className="view__bar-actions">
          <Segmented<Measure>
            ariaLabel="Measurement point"
            value={measure}
            onChange={setMeasure}
            options={[
              { value: 'crank', label: sourceLabel },
              { value: 'wheel', label: 'Wheel' },
            ]}
          />
          <Button icon="play" variant="primary" onClick={() => pull.play(() => setPulls((n) => n + 1))} disabled={pull.playing || entries.length === 0}>
            {pulling ? 'Pulling…' : 'Dyno pull'}
          </Button>
        </div>
      </div>

      <div className="dyno__peaks">
        {entries.map((e) => {
          const live = pulling ? liveAt(e) : null;
          if (pulling) {
            // The live display while the rollers sweep: the latest reading, not yet the peaks.
            return (
              <div key={e.key} className="peak-card is-live" aria-live="off">
                <div className="peak-card__name">
                  <Swatch color={e.color} dashed={e.dashed} /> {e.label}
                </div>
                <div className="peak-card__row">
                  <span className="peak-card__value">{live ? fmt(measure === 'crank' ? live.powerPs : live.wheelPowerPs) : '—'}</span>
                  <span className="peak-card__unit">PS</span>
                </div>
                <div className="peak-card__row">
                  <span className="peak-card__value">{live ? fmt(measure === 'crank' ? live.torqueNm : live.wheelTorqueNm) : '—'}</span>
                  <span className="peak-card__unit">{torqueUnit(e)}</span>
                </div>
                <div className="peak-card__meta">Pulling · {live ? `${fmt(xOf(live))} ${xUnit}` : 'spinning up'}</div>
              </div>
            );
          }
          return (
          <div key={e.key} className="peak-card">
            <div className="peak-card__name">
              <Swatch color={e.color} dashed={e.dashed} /> {e.label}
            </div>
            <div className="peak-card__row">
              <span className="peak-card__value">{fmt(measure === 'crank' ? e.sheet.peakPowerPs : e.sheet.peakWheelPowerPs)}</span>
              <span className="peak-card__unit">PS @ {e.sheet.axis === 'speed' ? `${fmt(e.sheet.peakPowerKmh)} km/h` : fmt(e.sheet.peakPowerRpm)}</span>
            </div>
            <div className="peak-card__row">
              <span className="peak-card__value">{fmt(measure === 'crank' ? e.sheet.peakTorqueNm : e.sheet.peakWheelTorqueNm)}</span>
              <span className="peak-card__unit">
                {torqueUnit(e)} @ {e.sheet.axis === 'speed' ? `${fmt(measure === 'crank' ? e.sheet.peakTorqueKmh : e.sheet.peakWheelTorqueKmh)} km/h` : fmt(e.sheet.peakTorqueRpm)}
              </span>
            </div>
            <div className="peak-card__meta">
              {e.sheet.axis === 'speed' ? 'electric' : `${fmt(e.sheet.peakBoostBar, 2)} bar peak`} · {fmt((e.sheet.peakPowerPs / e.massKg) * 1000)} PS/t
            </div>
          </div>
          );
        })}
        <div className="dyno__options">
          <Toggle checked={showStock} onChange={setShowStock} label="Show stock baseline" description="Dashed line when a car is tuned" />
          <Toggle checked={showTable} onChange={setShowTable} label="Table view" />
        </div>
      </div>

      {picking && (
        <CarPickerDialog
          title="Add a car to the dyno"
          onSelect={(id) => setSelected((s) => (s.includes(id) ? s : [...s, id]))}
          onClose={() => setPicking(false)}
        />
      )}

      {entries.length === 0 ? (
        <Panel>
          <p className="footnote">Add at least one car to plot.</p>
        </Panel>
      ) : (
        <>
          <Panel title={powerTitle} subtitle="Full load, steady state">
            <LineChart
              ariaLabel="Power versus engine speed"
              series={powerSeries}
              xLabel={xLabel}
              yLabel="PS"
              xDomain={xDomain}
              height={260}
              xFormat={rpmFmt}
              yFormat={(v) => fmt(v)}
              valueFormat={(v) => `${fmt(v, 1)} PS`}
              hoverX={hoverX}
              onHoverX={setHoverX}
              revealX={revealX}
              sweep={pulling}
              peaks={peaksOf('power')}
              peaksKey={pulls}
            />
          </Panel>
          <Panel title={torqueTitle} subtitle={torqueSubtitle}>
            <LineChart
              ariaLabel="Torque versus engine speed"
              series={torqueSeries}
              xLabel={xLabel}
              yLabel="Nm"
              xDomain={xDomain}
              height={220}
              xFormat={rpmFmt}
              yFormat={(v) => fmt(v)}
              valueFormat={(v) => `${fmt(v, 1)} Nm`}
              hoverX={hoverX}
              onHoverX={setHoverX}
              revealX={revealX}
              sweep={pulling}
              peaks={peaksOf('torque')}
              peaksKey={pulls}
            />
          </Panel>
          {!speedAxis && (
            <Panel title="Boost" subtitle={mixedEv ? 'Steady-state target, gauge pressure (electric cars read 0)' : 'Steady-state target, gauge pressure'}>
              <LineChart
                ariaLabel="Boost versus engine speed"
                series={boostSeries}
                xLabel={xLabel}
                yLabel="bar"
                xDomain={xDomain}
                yDomain={[0, 2]}
                height={170}
                xFormat={rpmFmt}
                yFormat={(v) => fmt(v, 1)}
                valueFormat={(v) => `${fmt(v, 2)} bar`}
                hoverX={hoverX}
                onHoverX={setHoverX}
                revealX={revealX}
                sweep={pulling}
                peaks={peaksOf('boost')}
                peaksKey={pulls}
              />
            </Panel>
          )}
          {!pulling && (
            <DynoSheetPanel
              key={pulls}
              entries={entries}
              reports={reports}
              measure={measure}
              sourceLabel={sourceLabel}
              xUnit={xUnit}
              torqueUnit={torqueUnit}
              afterPull={pulls > 0}
            />
          )}
          {showTable && (
            <Panel title="Dyno table" subtitle={`${measure === 'crank' ? sourceLabel : 'Wheel'} figures every ${speedAxis ? '20 km/h' : '500 rpm'}`}>
              <div className="table-scroll">
                <table className="table table--numeric">
                  <thead>
                    <tr>
                      <th scope="col">{xLabel}</th>
                      {entries.map((e) => (
                        <th key={e.key} scope="col" colSpan={2}>
                          {e.label}
                        </th>
                      ))}
                    </tr>
                    <tr>
                      <th scope="col" />
                      {entries.map((e) => [
                        <th key={`${e.key}p`} scope="col">PS</th>,
                        <th key={`${e.key}t`} scope="col">{torqueUnit(e)}</th>,
                      ])}
                    </tr>
                  </thead>
                  <tbody>
                    {tableRpms.map((rpm) => (
                      <tr key={rpm}>
                        <th scope="row">{fmt(rpm)}</th>
                        {entries.map((e) => {
                          const p = nearest(e.sheet.points, rpm);
                          return [
                            <td key={`${e.key}p`}>{p ? fmt(measure === 'crank' ? p.powerPs : p.wheelPowerPs) : '—'}</td>,
                            <td key={`${e.key}t`}>{p ? fmt(measure === 'crank' ? p.torqueNm : p.wheelTorqueNm) : '—'}</td>,
                          ];
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
          <p className="footnote">
            Wheel figures apply each car’s drivetrain efficiency, as a chassis dyno would read. Curves are modelled from
            rated outputs — see Garage for data sources.
            {anyEv && ' Electric wheel torque is the torque at the wheels (each motor through its own reduction, e.g. both Taycan axles), so it is many times the motor torque; electric wheel power is motor power × efficiency.'}
            {speedAxis && ' Electric cars are measured over road speed (best gear, shared output limits, no boost).'}
            {mixedEv && ' Electric cars are plotted against rear-motor rpm here; load only electric cars for a road-speed axis.'}
          </p>
        </>
      )}
    </div>
  );
}

/** The printout after a pull: every figure a dyno sheet states, one column per run. */
function DynoSheetPanel({
  entries,
  reports,
  measure,
  sourceLabel,
  xUnit,
  torqueUnit,
  afterPull,
}: {
  entries: readonly DynoEntry[];
  reports: readonly DynoReport[];
  measure: Measure;
  sourceLabel: string;
  xUnit: string;
  torqueUnit: (e: DynoEntry) => string;
  afterPull: boolean;
}) {
  const at = (x: number) => `${fmt(x)} ${xUnit}`;
  const span = ([a, b]: [number, number]) => (a === b ? at(a) : `${fmt(a)}–${fmt(b)} ${xUnit}`);
  const other = measure === 'crank' ? 'wheel' : sourceLabel.toLowerCase();
  const rows: { label: string; cell: (r: DynoReport, e: DynoEntry) => string }[] = [
    { label: 'Peak power', cell: (r) => `${fmt(r.peakPower.value)} PS (${fmt(r.peakPower.value * 0.73549875)} kW) @ ${at(r.peakPower.x)}` },
    { label: 'Peak torque', cell: (r, e) => `${fmt(r.peakTorque.value)} ${torqueUnit(e)} @ ${at(r.peakTorque.x)}` },
    { label: `Peak power (${other})`, cell: (r) => `${fmt(r.otherPeakPowerPs)} PS · drivetrain loss ${fmt(r.drivetrainLossPct, 1)} %` },
    { label: 'Power band (≥ 90 % of peak)', cell: (r) => span(r.powerBand) },
    { label: 'Mean power in the band', cell: (r) => `${fmt(r.powerBandMeanPs)} PS` },
    { label: 'Torque plateau (≥ 95 % of peak)', cell: (r) => span(r.torquePlateau) },
    { label: 'Peak boost', cell: (r, e) => (r.peakBoost ? `${fmt(r.peakBoost.value, 2)} bar @ ${at(r.peakBoost.x)}` : e.sheet.axis === 'speed' ? 'electric' : 'naturally aspirated') },
    { label: 'Power-to-weight', cell: (r, e) => `${fmt((r.peakPower.value / e.massKg) * 1000)} PS/t (${fmt(e.massKg)} kg)` },
    { label: 'Sweep', cell: (r) => span(r.range) },
  ];
  return (
    <Panel
      className={`dyno__sheet ${afterPull ? 'is-revealed' : ''}`}
      title={afterPull ? 'Dyno sheet · pull complete' : 'Dyno sheet'}
      subtitle={`${measure === 'crank' ? sourceLabel : 'Wheel'} figures, full load, steady state`}
    >
      <div className="table-scroll">
        <table className="table table--numeric dyno__sheet-table">
          <thead>
            <tr>
              <th scope="col">Figure</th>
              {entries.map((e) => (
                <th key={e.key} scope="col">
                  <span className="cell-vehicle">
                    <Swatch color={e.color} dashed={e.dashed} /> {e.label}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                {entries.map((e, i) => (
                  <td key={e.key}>{row.cell(reports[i], e)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
