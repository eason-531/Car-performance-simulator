import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PowertrainSound, SoundButton } from '../audio/PowertrainAudio';
import type { AutoDriveView, CruiseView, DisengageReason, TrafficView } from '../assist/liveDrive';
import { AssistBar, AutoDriveToggle, CruisePanel, LaneButton } from '../components/DriveAssist';
import { ArcGauge, type GaugeZone } from '../components/ArcGauge';
import { Icon } from '../components/Icon';
import { Paddle } from '../components/Paddle';
import { Pedal } from '../components/Pedal';
import { RoadView } from '../components/RoadView';
import { ShiftLights } from '../components/ShiftLights';
import { CarSwitcher } from '../components/catalog/CarPicker';
import { Badge, Button, Segmented, Toggle } from '../components/ui';
import { useDriveFit } from '../hooks/useDriveFit';
import type { DigitalAction } from '../input/actions';
import { InputRouter, readPads } from '../input/gamepad';
import { useDriveSimulation, type LateRefusal } from '../hooks/useDriveSimulation';
import { STATUS, seriesColor } from '../lib/colors';
import { fmt, fmtSeconds } from '../lib/format';
import { speedDial } from '../lib/speedDial';
import { computeDyno, topSpeedKmh } from '../physics/dyno';
import { electricGearCount } from '../physics/electric';
import { isContinuousCvt } from '../physics/gearbox';
import { kwToPs } from '../physics/units';
import { useApp } from '../state/AppState';
import { describeTuning } from '../tuning/tuning';

const BOOST_MIN = -1;
/** Paddle or mode request on a continuous e-CVT. */
const NO_STEPS = 'Continuous e-CVT: no gears to select';
const POWER_SPLIT_NOTE = 'Power-split e-CVT approximated by the simulator\'s continuous CVT model with the motors on their axles; MG1, the battery\'s charge state and the manufacturer deployment strategy are not modelled.';

export function DriveView() {
  const app = useApp();
  const spec = app.activeVehicle;
  const vehicle = app.simVehicle(spec.id);
  // A continuous e-CVT (power split) has no steps: always the automatic ratio control, no Manual mode.
  const continuous = isContinuousCvt(vehicle.transmission);
  const mode = continuous ? 'auto' : app.settings.shiftMode;
  // Simulated stepped gearbox on an electric car (e.g. N e-Shift): off by
  // default, switched on per car here, and reset when the car changes.
  const vs = vehicle.electric?.virtualShift ?? null;
  const [virtualFor, setVirtualFor] = useState<string | null>(null);
  const [carId, setCarId] = useState(spec.id);
  if (carId !== spec.id) {
    setCarId(spec.id);
    setVirtualFor(null);
  }
  const virtual = !!vs && virtualFor === spec.id;
  // A command made while the simulation was still catching up runs at its logical time; a refusal then shows here.
  const lateRef = useRef<(r: LateRefusal) => void>(() => {});
  const onLate = useCallback((r: LateRefusal) => lateRef.current(r), []);
  const { snapshot: s, setPedal, releaseInputs, shift, boost, reset, runSamples, toggleAutoDrive, setTraffic, setSeed, setRoad, changeLane, cruise } = useDriveSimulation(vehicle, mode, virtual, onLate);
  const color = seriesColor(spec.colorSlot ?? 0);
  const rootRef = useRef<HTMLDivElement>(null);
  useDriveFit(rootRef);
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showFlash = useCallback((msg: string) => {
    setFlash(msg);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 1200);
  }, []);
  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);
  useEffect(() => {
    lateRef.current = (r) => {
      if (r.action === 'autoDrive') showFlash('Release the brake to start Auto Drive');
      else if (r.message) showFlash(r.message);
    };
  });

  const toggleAuto = useCallback(() => {
    if (toggleAutoDrive() === 'refused') showFlash('Release the brake to start Auto Drive');
  }, [toggleAutoDrive, showFlash]);
  const lane = useCallback(
    (dir: -1 | 1) => {
      const r = changeLane(dir);
      if (!r.ok && r.message) showFlash(r.message);
    },
    [changeLane, showFlash],
  );
  const cruiseAction = useCallback(
    (a: 'set' | 'up' | 'down' | 'cancel' | 'resume') => {
      const r = cruise(a);
      if (!r.ok && r.message) showFlash(r.message);
    },
    [cruise, showFlash],
  );

  const pressBoost = useCallback(() => {
    const r = boost();
    if (!r.ok && r.reason) showFlash(r.reason);
  }, [boost, showFlash]);

  const doShift = useCallback(
    (dir: 1 | -1) => {
      if (continuous) {
        showFlash(NO_STEPS);
        return;
      }
      if (mode !== 'manual') {
        app.setShiftMode('manual');
      }
      const r = shift(dir);
      if (!r.ok && r.reason) showFlash(r.reason);
    },
    [continuous, mode, app, shift, showFlash],
  );

  // Driving input from the keyboard, controllers and wheels, through the remappable named actions (Controls page).
  const controls = app.controls;
  const controlsRef = useRef(controls);
  useEffect(() => {
    controlsRef.current = controls;
  });
  const router = useMemo(() => new InputRouter(() => controlsRef.current), []);
  const perform = useCallback(
    (a: DigitalAction) => {
      if (a === 'shiftUp') doShift(1);
      else if (a === 'shiftDown') doShift(-1);
      else if (a === 'shiftMode') {
        if (continuous) showFlash(NO_STEPS);
        else app.setShiftMode(mode === 'auto' ? 'manual' : 'auto');
      } else if (a === 'reset') reset();
      else if (a === 'autoDrive') toggleAuto();
      else if (a === 'laneLeft') lane(-1);
      else if (a === 'laneRight') lane(1);
      else if (a === 'cruiseSet') cruiseAction('set');
      else if (a === 'cruiseResume') cruiseAction('resume');
      else if (a === 'cruiseCancel') cruiseAction('cancel');
      else if (a === 'cruiseUp') cruiseAction('up');
      else if (a === 'cruiseDown') cruiseAction('down');
      else if (a === 'boost') pressBoost();
    },
    [doShift, continuous, showFlash, app, mode, reset, toggleAuto, lane, cruiseAction, pressBoost],
  );
  const performRef = useRef(perform);
  useEffect(() => {
    performRef.current = perform;
  });

  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');
    };
    let last = { throttle: 0, brake: 0 };
    const syncKeyPedals = () => {
      const p = router.keyPedals();
      setPedal('key', 'throttle', p.throttle);
      setPedal('key', 'brake', p.brake);
    };
    const down = (e: KeyboardEvent) => {
      // A focused pedal handles its own arrow keys (and marks them handled).
      if (e.defaultPrevented || isTyping(e) || e.metaKey || e.ctrlKey) return;
      const fired = router.keyDown(e.key.toLowerCase(), e.repeat);
      if (fired === null) return;
      syncKeyPedals();
      for (const a of fired) performRef.current(a);
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (router.keyUp(e.key.toLowerCase())) syncKeyPedals();
    };
    // Losing focus or hiding the app releases every held pedal (keys, touch and controllers) and makes every
    // held control wait for a fresh press; Auto Drive and cruise keep running with the simulation.
    const blur = () => {
      router.release();
      releaseInputs();
      last = { throttle: 0, brake: 0 };
    };
    // Hidden and shown again: anything still held needs a fresh press either way.
    const visibility = () => blur();
    // Controllers and wheels: read once per frame while the page is shown (the browser only reports them then).
    let raf = 0;
    const pollPads = () => {
      raf = requestAnimationFrame(pollPads);
      if (document.visibilityState === 'hidden') return;
      const r = router.poll(readPads());
      if (r.throttle !== last.throttle) setPedal('pad', 'throttle', r.throttle);
      if (r.brake !== last.brake) setPedal('pad', 'brake', r.brake);
      last = { throttle: r.throttle, brake: r.brake };
      for (const a of r.pressed) performRef.current(a);
    };
    raf = requestAnimationFrame(pollPads);
    // A controller or wheel that disconnects lets go of its pedals at once.
    const disconnected = () => {
      const r = router.poll(readPads());
      setPedal('pad', 'throttle', r.throttle);
      setPedal('pad', 'brake', r.brake);
      last = { throttle: r.throttle, brake: r.brake };
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    window.addEventListener('gamepaddisconnected', disconnected);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      window.removeEventListener('gamepaddisconnected', disconnected);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [router, setPedal, releaseInputs]);

  const dyno = useMemo(() => computeDyno(vehicle), [vehicle]);
  const dial = useMemo(() => speedDial(topSpeedKmh(vehicle)), [vehicle]);
  // Electric cars: motor speed, a power gauge in place of boost, and no
  // shift controls on a single-speed drive.
  const ev = vehicle.electric;
  const singleSpeed = !!ev && electricGearCount(ev) === 1 && !virtual;
  // No driver-selectable gears: no Auto/Manual switch, shift lights or paddles.
  const noSteps = singleSpeed || continuous;
  const powerMax = ev ? Math.ceil(((ev.boost?.systemPowerW ?? ev.systemPowerW) / 1000) / 100) * 100 : 0;
  const boostSpec = spec.electric?.boost;
  const boostButton = ev?.boost?.trigger === 'driver' && boostSpec ? boostSpec.label : null;
  const e = vehicle.engine;
  const redlineRpm = virtual ? vs.redlineRpm : e.redlineRpm;
  const tachMax = Math.ceil(((virtual ? vs.revLimitRpm : e.revLimitRpm) + 300) / 1000);
  const tachZones = useMemo<GaugeZone[]>(() => [{ from: redlineRpm / 1000, to: tachMax, color: STATUS.critical }], [redlineRpm, tachMax]);
  const boostMax = Math.max(2, Math.ceil(dyno.peakBoostBar + 0.4));
  const boostZones = useMemo<GaugeZone[]>(() => [{ from: BOOST_MIN, to: 0, color: '#3a3f46' }], []);
  const wot = virtual ? vs.transmission.wotUpshiftRpm : vehicle.transmission.wotUpshiftRpm;
  const shiftRpm = mode === 'auto' ? wot[Math.min(s.gear, s.gearCount, wot.length) - 1] : redlineRpm;
  const fmtTach = useCallback((v: number) => String(v), []);
  const fmtBoost = useCallback((v: number) => (v > 0 ? `+${v}` : String(v)), []);
  const fmtSpeed = useCallback((v: number) => String(v), []);

  const timer = s.timer;
  const m = timer.metrics;
  const canSave = timer.status !== 'ready' && timer.elapsedS > 1 && m.topSpeedKmh > 20;

  const saveRun = () => {
    app.saveResult({
      source: 'drive',
      vehicleId: spec.id,
      vehicleName: spec.shortName,
      colorSlot: spec.colorSlot ?? -1,
      tuningLabel:
        describeTuning(spec, app.tuningFor(spec.id)) +
        (virtual ? ` · ${vs.label}` : '') +
        (s.autoDrive.usedThisRun ? ' · Auto Drive' : '') +
        (s.autoDrive.cruiseUsedThisRun ? ' · Cruise' : ''),
      tuning: app.tuningFor(spec.id),
      launch: 'driver',
      powerPs: dyno.peakPowerPs,
      torqueNm: dyno.peakTorqueNm,
      massKg: vehicle.massKg,
      metrics: m,
      trace: runSamples(),
    });
    app.notify('Run saved to Results', 'good');
  };

  const auto = s.autoDrive;
  const automated = auto.engaged || s.cruise.state === 'cruise';
  const status = autoDriveStatus(auto, s.cruise, s.traffic);

  const boostControl = boostButton ? (
    <button
      type="button"
      className={`boost-btn ${singleSpeed ? 'boost-btn--slot ' : ''}${s.boostActive ? 'is-active' : s.boostRecoveryS > 0 ? 'is-recovering' : ''}`}
      onClick={pressBoost}
      title={`${boostButton} (N key): ${fmt(ev!.boost!.systemPowerW / 1000)} kW for ${fmt(ev!.boost!.durationS)} s`}
      aria-label={`${boostButton}: ${s.boostActive ? `running, ${Math.ceil(s.boostS - 1e-6)} s left` : s.boostRecoveryS > 0 ? `recovering, ready in ${Math.ceil(s.boostRecoveryS - 1e-6)} s` : 'ready'}`}
    >
      <span className="boost-btn__label">{boostButton}</span>
      <span className="boost-btn__state">
        {s.boostActive ? `${Math.ceil(s.boostS - 1e-6)} s` : s.boostRecoveryS > 0 ? `Ready in ${Math.ceil(s.boostRecoveryS - 1e-6)} s` : 'Ready'}
      </span>
    </button>
  ) : null;

  return (
    <div className="view drive" ref={rootRef}>
      <PowertrainSound
        spec={spec}
        virtualShift={s.virtualShiftActive}
        frame={s.vehicleId === spec.id ? {
          rpm: s.rpm, throttle: s.throttle, boostBar: s.boostBar, gear: s.gear,
          shift: s.shift, cvtStep: s.cvtStepping || mode === 'manual', fuelCut: s.fuelCut, powerKw: s.motorPowerKw,
        } : null}
      />
      <div className="view__bar">
        <CarSwitcher value={spec.id} onChange={app.setActiveVehicle} label="Active car" />
        <div className="view__bar-actions">
          {vs && (
            <div className="drive__virtual-shift">
              <Toggle
                checked={virtual}
                onChange={(on) => setVirtualFor(on ? spec.id : null)}
                label={vs.label}
                description={s.virtualSuspended ? `Paused while ${boostSpec?.label ?? 'the boost'} runs` : `Simulated ${vs.transmission.overallRatios.length}-speed shifts`}
              />
            </div>
          )}
          {!noSteps && (
            <Segmented
              ariaLabel="Gear-shift mode"
              value={mode}
              onChange={app.setShiftMode}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'manual', label: 'Manual' },
              ]}
            />
          )}
          <Button icon="reset" onClick={reset}>
            Reset
          </Button>
          <SoundButton />
        </div>
      </div>

      <div className="drive__cluster panel">
        <div className="drive__gauge drive__gauge--side">
          <ArcGauge
            value={s.speedKmh}
            min={0}
            max={dial.max}
            majorStep={dial.step}
            minorPerMajor={4}
            labelFormat={fmtSpeed}
            color={color}
            ariaLabel="Speed"
            ariaValueText={`${Math.round(s.speedKmh)} km/h`}
          >
            <div className="readout">
              <span className="readout__big">{Math.round(s.speedKmh)}</span>
              <span className="readout__unit">km/h</span>
            </div>
          </ArcGauge>
          <div className="drive__gauge-title">Speed</div>
        </div>

        <div className="drive__gauge drive__gauge--main">
          {!noSteps && <ShiftLights rpm={s.rpm} shiftRpm={shiftRpm} />}
          <ArcGauge
            value={s.rpm / 1000}
            min={0}
            max={tachMax}
            majorStep={1}
            minorPerMajor={5}
            labelFormat={fmtTach}
            zones={tachZones}
            color={color}
            ariaLabel={virtual ? 'Simulated engine speed' : ev ? 'Motor speed' : 'Engine speed'}
            ariaValueText={`${Math.round(s.rpm)} rpm`}
          >
            <div className="readout readout--gear">
              <span className="readout__mode">{ev && !virtual ? 'EV' : continuous ? 'e-CVT' : mode === 'auto' ? 'D' : 'M'}</span>
              {/* A continuous e-CVT has no step to show: the selector position instead. */}
              <span className={`readout__gear ${s.shifting ? 'is-shifting' : ''}`}>{continuous ? 'D' : s.gear}</span>
              <span className="readout__rpm">{fmt(Math.round(s.rpm / 10) * 10)} rpm</span>
            </div>
          </ArcGauge>
          <div className="drive__gauge-title">{virtual ? 'Simulated RPM ×1000' : ev ? 'Motor rpm ×1000' : 'RPM ×1000'}</div>
          {flash && (
            <div className="drive__flash" role="status">
              <Icon name="warning" size={18} /> {flash}
            </div>
          )}
        </div>

        <div className="drive__gauge drive__gauge--side">
          {ev ? (
            <>
              <ArcGauge
                value={s.motorPowerKw}
                min={0}
                max={powerMax}
                majorStep={100}
                minorPerMajor={4}
                labelFormat={fmtTach}
                color={color}
                ariaLabel="Motor power"
                ariaValueText={`${Math.round(s.motorPowerKw)} kW`}
              >
                <div className="readout">
                  <span className="readout__big readout__big--sm">{fmt(Math.round(s.motorPowerKw))}</span>
                  <span className="readout__unit">kW{s.boostActive ? ' · boost' : ''}</span>
                </div>
              </ArcGauge>
              <div className="drive__gauge-title">Power</div>
            </>
          ) : (
          <>
          <ArcGauge
            value={s.boostBar}
            min={BOOST_MIN}
            max={boostMax}
            majorStep={1}
            minorPerMajor={4}
            labelFormat={fmtBoost}
            zones={boostZones}
            origin={0}
            color={color}
            ariaLabel="Boost pressure"
            ariaValueText={`${s.boostBar.toFixed(2)} bar`}
          >
            <div className="readout">
              <span className="readout__big readout__big--sm">{s.boostBar >= 0 ? '+' : '−'}{Math.abs(s.boostBar).toFixed(2)}</span>
              <span className="readout__unit">bar boost</span>
            </div>
          </ArcGauge>
          <div className="drive__gauge-title">Boost</div>
          </>
          )}
        </div>

        <div className="drive__telemetry">
          <TelemetryRow label={ev ? (ev.motors.length > 1 ? 'Rear motor torque' : 'Motor torque') : 'Engine torque'} value={`${fmt(Math.max(0, s.engineTorqueNm))} Nm`} />
          <TelemetryRow label="Wheel power" value={`${fmt(kwToPs(s.wheelPowerKw))} PS`} />
          <TelemetryRow label="Long. accel" value={`${s.accelG >= 0 ? '' : '−'}${Math.abs(s.accelG).toFixed(2)} g`}>
            <div className="gbar" aria-hidden="true">
              <div className="gbar__fill" style={{ transform: `scaleX(${Math.max(-1, Math.min(1, s.accelG))})`, background: color }} />
            </div>
          </TelemetryRow>
          <div className="lights" aria-label="Warning lights">
            <Light on={s.tractionLimited} label="TC" tone="warning" title="Traction control active" />
            <Light on={s.speedLimited} label="LIM" tone="warning" title="Speed limiter" />
            {(!ev || virtual) && <Light on={s.fuelCut} label="REV" tone="critical" title={virtual ? 'Simulated rev limiter' : 'Rev limiter'} />}
            {ev?.boost && <Light on={s.boostActive} label="BST" tone="good" title="Published boost active" />}
            {ev?.boost?.armed && <Light on={s.launchPrimed} label="LC" tone="good" title="Launch control ready — release the brake to launch with the boost" />}
            <Light on={s.autoHold} label="HOLD" tone="good" title="Auto Hold (released by the throttle)" />
            {!ev && <Light on={s.coupling === 'locked' && !s.clutchOpen} label={vehicle.transmission.torqueConverter ? 'L/U' : 'CLU'} tone="good" title={vehicle.transmission.torqueConverter ? 'Converter lock-up' : 'Clutch closed'} />}
          </div>
        </div>
      </div>

      <RoadView distanceM={s.distanceM} speedKmh={s.speedKmh} timeS={s.timeS} color={color} traffic={s.traffic} auto={auto} lane={s.lane} />
      {/*
        One fixed-height row under the road: lane buttons at the edges and the
        Auto Drive / cruise status between them. The status is clamped to two
        lines (full text in the tooltip), so a status change never moves the
        paddles and pedals below it.
      */}
      <div className="drive__roadbar">
        <LaneButton direction={-1} onPress={() => lane(-1)} changing={s.lane.signal < 0} />
        <AutoDriveToggle auto={auto} onToggle={toggleAuto} />
        <p className={`drive__assist-note drive__assist-note--${status.tone}`} title={`${status.title}. ${status.detail}`}>
          <strong role="status">{status.title}</strong> <span>{status.detail}</span>
        </p>
        <span className="drive__odo">{fmt(s.distanceM / 1000, 2)} km</span>
        <LaneButton direction={1} onPress={() => lane(1)} changing={s.lane.signal > 0} />
      </div>

      <div className="drive__controls">
        <div className="drive__pedal-col">
          <Pedal kind="brake" value={s.brake} onChange={(v) => setPedal('pointer', 'brake', v)} keyHint={automated ? 'Cancels' : '↓ / S'} />
        </div>

        <div className="drive__center">
          <div className="paddles">
            {!noSteps && <Paddle direction={-1} onShift={doShift} label="Shift down" title="Shift down (Q or ←)" />}
            {singleSpeed && boostControl && <span aria-hidden="true" />}
            <div className="paddles__gear">
              <span className="paddles__gear-label">{singleSpeed ? 'Single-speed' : continuous ? 'Continuous e-CVT' : mode === 'auto' ? 'Automatic' : 'Manual'}</span>
              <span className="paddles__tune" title="Change in Tuning">{describeTuning(spec, app.tuningFor(spec.id))}</span>
              {continuous ? (
                <>
                  <span className="paddles__gear-value" aria-label={`CVT ratio ${s.cvtRatio.toFixed(2)} to 1`}>
                    {s.cvtRatio.toFixed(2)}
                    <small>:1</small>
                  </span>
                  <span className="paddles__tune" title={POWER_SPLIT_NOTE}>Power split ≈ CVT model</span>
                </>
              ) : (
                <span className="paddles__gear-value">
                  {s.gear}
                  <small>/{s.gearCount}</small>
                </span>
              )}
            </div>
            {!noSteps && <Paddle direction={1} onShift={doShift} label="Shift up" title="Shift up (E or →)" />}
            {/* Single-speed drive: the boost button takes the free paddle slot instead of a row of its own. */}
            {singleSpeed && boostControl}
          </div>

          {boostControl && !singleSpeed && boostControl}

          <CruisePanel cruise={s.cruise} onAction={cruiseAction} />
        </div>

        <div className="drive__pedal-col">
          <Pedal kind="throttle" value={s.throttle} onChange={(v) => setPedal('pointer', 'throttle', v)} keyHint={auto.engaged ? 'Auto Drive' : s.cruise.state === 'cruise' ? 'Cruise' : '↑ / W'} />
        </div>
      </div>

      {/* Setup and results under the driving controls, so they never push the paddles or pedals out of view. */}
      <div className="drive__lower">
        <AssistBar
          traffic={s.traffic}
          onTraffic={(m) => setTraffic(m)}
          onReroll={() => setSeed(1 + Math.floor(Math.random() * 9999))}
          onRoad={setRoad}
        />

        <div className="timer panel">
          <div className="timer__head">
            <span className="timer__title">Performance timer</span>
            <Badge tone={timer.status === 'running' ? 'good' : timer.armed ? 'reported' : 'neutral'}>
              {timer.status === 'running' ? 'Recording' : timer.armed ? 'Armed — launch' : 'Stop to arm'}
            </Badge>
          </div>
          <div className="timer__grid">
            <TimerCell label="0–100" value={fmtSeconds(m.zeroTo100KmhS)} />
            <TimerCell label="0–200" value={fmtSeconds(m.zeroTo200KmhS)} />
            <TimerCell label="¼ mile" value={fmtSeconds(m.quarterMileS)} />
            <TimerCell label="Elapsed" value={fmtSeconds(timer.elapsedS, 1)} />
          </div>
          <Button icon="save" variant="primary" onClick={saveRun} disabled={!canSave} className="timer__save">
            Save run
          </Button>
        </div>
      </div>

    </div>
  );
}

const CANCEL_TEXT: Record<DisengageReason, string> = {
  brake: 'Cancelled — brake pressed',
  switch: 'Auto Drive switched off',
  focus: 'Off — the app lost focus',
  reset: 'Off — car reset',
  vehicle: 'Off — car changed',
};

const LEVEL_TEXT: Record<string, string> = { 'very-sparse': 'very sparse', sparse: 'sparse', mid: 'mid', heavy: 'heavy', jam: 'congestion' };

function leadText(t: TrafficView): string {
  const l = t.lead;
  if (!l) return t.mode === 'off' ? 'No traffic' : 'Lane clear';
  const gap = l.timeGapS !== null ? `${fmt(Math.max(0, l.gapM))} m · ${l.timeGapS.toFixed(1)} s gap` : `${fmt(Math.max(0, l.gapM))} m`;
  return `${l.cutIn ? 'Cut-in ' : 'Lead '}${fmt(l.speedKmh)} km/h · ${gap}`;
}

function trafficText(t: TrafficView): string {
  const road = `${t.road.preset === 'taiwan' ? 'Taiwan' : 'Autobahn'} ${t.road.limitKmh === null ? 'no limit' : `${t.road.limitKmh} km/h`}`;
  const level = t.mode === 'auto' && t.level ? ` · Auto: ${LEVEL_TEXT[t.level]}` : '';
  const scenario = t.note ? ` · ${t.note}` : '';
  return `${road}${level}${scenario}`;
}

/** One-line status for the HUD under the road: Auto Drive or cruise state, the lead and the traffic setting. */
function autoDriveStatus(a: AutoDriveView, c: CruiseView, t: TrafficView): { tone: 'off' | 'good' | 'warning' | 'critical'; title: string; detail: string } {
  const pedals = a.brake > 0.005 ? `brake ${fmt(a.brake * 100)} %` : `throttle ${fmt(a.throttle * 100)} %`;
  if (!a.engaged && c.state === 'cruise') {
    return {
      tone: 'good',
      title: a.override ? `Cruise ${c.setKmh} km/h · accelerator override` : `Cruise ${c.setKmh} km/h`,
      detail: `Holds the set speed with the accelerator only (coasts above it; you brake for traffic) · requested ${pedals} · ${leadText(t)} · ${trafficText(t)}`,
    };
  }
  if (!a.engaged) {
    const recent = a.lastDisengage && a.lastDisengage.agoS < 4 ? a.lastDisengage : null;
    return {
      tone: recent?.reason === 'brake' ? 'warning' : 'off',
      title: recent ? CANCEL_TEXT[recent.reason] : 'Auto Drive off',
      detail:
        t.mode === 'off'
          ? 'Auto Drive is a simulator aid that works the accelerator and brake for you: 100 % throttle when the lane is clear, a 2-second gap behind traffic, and the cruise set speed as an optional cap. Gears, lanes and drivetrain stay yours. Brake or tap Auto Drive (A) to cancel.'
          : `${leadText(t)} · ${trafficText(t)} · Auto Drive is a simulator aid for accelerator and brake; brake or tap it to cancel.`,
    };
  }
  const cap = c.state === 'cap' ? ` · cap ${c.setKmh} km/h` : '';
  const title = a.override
    ? 'Driver override'
    : a.mode === 'braking'
      ? 'Braking'
      : a.mode === 'stopped'
        ? 'Holding behind lead'
        : a.mode === 'following'
          ? 'Following'
          : a.mode === 'cruising'
            ? 'Holding the set speed'
            : 'Accelerating';
  const tone = a.mode === 'braking' || a.mode === 'stopped' ? 'critical' : a.mode === 'following' ? 'warning' : 'good';
  return { tone, title: `${title}${cap}`, detail: `${leadText(t)} · requested ${pedals} · ${trafficText(t)}` };
}

function TelemetryRow({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="telemetry-row">
      <span className="telemetry-row__label">{label}</span>
      <span className="telemetry-row__value">{value}</span>
      {children}
    </div>
  );
}

function TimerCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="timer__cell">
      <span className="timer__label">{label}</span>
      <span className="timer__value">{value}</span>
    </div>
  );
}

function Light({ on, label, tone, title }: { on: boolean; label: string; tone: 'warning' | 'critical' | 'good'; title: string }) {
  return (
    <span className={`light ${on ? `is-on light--${tone}` : ''}`} title={title} aria-label={`${title}: ${on ? 'on' : 'off'}`}>
      {label}
    </span>
  );
}
