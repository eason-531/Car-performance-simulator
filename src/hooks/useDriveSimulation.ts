import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BRAKE_CANCEL,
  DEFAULT_TRAFFIC_SEED,
  LiveDriveLoop,
  NEUTRAL_REFUSAL,
  type AutoDriveView,
  type CommandResult,
  type CruiseView,
  type DisengageReason,
  type PlayerLaneView,
  type TrafficView,
} from '../assist/liveDrive';
import { SIM_DEFAULT_POLICY, policyKey, type GapPolicy } from '../assist/accGap';
import { defaultRoad, type RoadSettings, type TrafficMode } from '../assist/road';
import { FIXED_DT } from '../physics/constants';
import type { LiveTimerView } from '../physics/liveTimer';
import { DriveScheduler } from './driveScheduler';
import { SimClock } from './simClock';
import type { TraceSample } from '../physics/runners';
import type { ShiftRequestResult } from '../physics/simulator';
import type { DriveMode } from '../physics/gearbox';
import type { CouplingState, ShiftMode, SimVehicle } from '../physics/types';
import { msToKmh } from '../physics/units';

export interface DriveSnapshot {
  vehicleId: string;
  speedKmh: number;
  rpm: number;
  gear: number;
  gearCount: number;
  /** CVT pulley ratio (before the final drive); 0 without a CVT. */
  cvtRatio: number;
  shifting: boolean;
  /** The shift in progress (simulation seconds), or null. */
  shift: { from: number; to: number; elapsedS: number; durationS: number } | null;
  /** CVT: the step-shift program is selecting simulated steps. */
  cvtStepping: boolean;
  /** Gear selector in N: nothing drives the wheels and the engine revs freely. */
  neutral: boolean;
  /** Drive selected from N near standstill, waiting for the revs to drop before it engages. */
  engagingDrive: boolean;
  boostBar: number;
  throttle: number;
  brake: number;
  accelG: number;
  engineTorqueNm: number;
  wheelPowerKw: number;
  tractionLimited: boolean;
  speedLimited: boolean;
  fuelCut: boolean;
  coupling: CouplingState;
  /** Clutch disengaged during a clutch-open shift (manual or automated manual). */
  clutchOpen: boolean;
  /** Electric cars: motor output, kW, and whether a published boost is running. */
  motorPowerKw: number;
  boostActive: boolean;
  /** Electric cars: boost seconds left, recovery seconds before the boost button works again, and a primed launch. */
  boostS: number;
  boostRecoveryS: number;
  launchPrimed: boolean;
  /** Simulated stepped gearbox switched on but paused while a boost runs. */
  virtualSuspended: boolean;
  virtualShiftActive: boolean;
  /** The gearbox settings in effect in the simulation (a change made while it catches up applies at its own time). */
  shiftMode: ShiftMode;
  driveMode: DriveMode;
  distanceM: number;
  /** Auto Hold is keeping the car stationary until the throttle is pressed. */
  autoHold: boolean;
  timer: LiveTimerView;
  /** Simulation time since the last reset, s. */
  timeS: number;
  autoDrive: AutoDriveView;
  cruise: CruiseView;
  lane: PlayerLaneView;
  traffic: TrafficView;
}

/** Simulation work per animation frame, ms (the rest of a 60 Hz frame is left to rendering). */
const FRAME_BUDGET_MS = 8;
/** Simulation work per background, catch-up or lifecycle task, ms (keeps each task short). */
const TASK_BUDGET_MS = 25;
/** Background timer period, ms. Chrome throttles it to about once a second, or once a minute in long-hidden tabs. */
const BACKGROUND_TICK_MS = 250;
/** Longest stretch of missed wall time that is still simulated, s; anything older is dropped. */
export const MAX_CATCH_UP_S = 30 * 60;

/** Touch / on-screen pedals, keys, and controllers or wheels (analog). */
export type InputSource = 'pointer' | 'key' | 'pad';

/**
 * A command issued while the simulation was still catching up runs later, at its logical time; if it is
 * refused then, this reports it (the immediate return value was provisional).
 */
export interface LateRefusal {
  action: 'autoDrive' | 'shift' | 'boost' | 'lane' | 'cruise' | 'traffic' | 'neutral';
  message?: string;
}

function snapshotOf(loop: LiveDriveLoop): DriveSnapshot {
  const sim = loop.sim;
  const s = sim.state;
  return {
    vehicleId: loop.vehicle.id,
    speedKmh: msToKmh(s.speed),
    rpm: s.engineRpm,
    gear: s.gear,
    gearCount: sim.gearCount,
    cvtRatio: loop.vehicle.transmission.cvt ? s.cvtRatio : 0,
    shifting: s.shift !== null,
    shift: s.shift ? { from: s.shift.from, to: s.shift.to, elapsedS: s.shift.elapsed, durationS: s.shift.duration } : null,
    cvtStepping: s.cvtStepping,
    neutral: sim.neutral,
    engagingDrive: sim.engagingDrive,
    boostBar: sim.boostBar,
    throttle: loop.applied.throttle,
    brake: loop.applied.brake,
    accelG: s.accelFiltered / 9.80665,
    engineTorqueNm: s.engineTorqueNm,
    wheelPowerKw: Math.max(0, (s.driveForceN * s.speed) / 1000),
    tractionLimited: s.tractionLimited,
    speedLimited: s.speedLimited,
    fuelCut: s.fuelCut,
    coupling: s.coupling,
    clutchOpen: s.clutchOpen,
    motorPowerKw: s.motorPowerKw,
    boostActive: s.boostS > 0,
    boostS: s.boostS,
    boostRecoveryS: s.boostRecoveryS,
    launchPrimed: s.launchPrimed,
    virtualSuspended: sim.virtualShiftSuspended,
    virtualShiftActive: sim.virtualShift && !sim.virtualShiftSuspended,
    shiftMode: sim.shiftMode,
    driveMode: sim.driveMode,
    distanceM: s.distance,
    autoHold: loop.hold,
    timer: loop.timer.view,
    timeS: loop.time,
    autoDrive: loop.autoDriveView(),
    cruise: loop.cruise,
    lane: loop.laneView,
    traffic: loop.trafficView(),
  };
}

/**
 * Real-time driving loop. The physics advances in FIXED_DT steps against the
 * wall clock (SimClock), independently of rendering: animation frames,
 * a background timer, continuation tasks and page lifecycle events all drain
 * the same time account, so a throttled, hidden or frozen tab still advances
 * by exactly the time that passed (in bounded chunks) and nothing is counted
 * twice. Each step goes through `LiveDriveLoop`: driver pedals (or the winning
 * Auto Drive / cruise request), pedal smoothing, Auto Hold, the vehicle
 * simulator, the live timer and traffic. Rendering reads the latest state on
 * each frame.
 */
export function useDriveSimulation(
  vehicle: SimVehicle,
  shiftMode: ShiftMode,
  virtualShift = false,
  onLateRefusal?: (r: LateRefusal) => void,
  /** Following gap for Auto Drive (the global ACC setting resolved for this car). */
  gap: GapPolicy = SIM_DEFAULT_POLICY,
  /** Global drive mode (Normal / Sport): the automatic's gear choice; applies to every car, also after a car change. */
  driveMode: DriveMode = 'normal',
  /** Traffic, seed and road the first session starts with (the saved choice); later car changes keep the running one. */
  initialTraffic?: { mode: TrafficMode; seed: number; road: RoadSettings },
) {
  const loopRef = useRef<LiveDriveLoop | null>(null);
  const targets = useRef({ pointer: { throttle: 0, brake: 0 }, key: { throttle: 0, brake: 0 }, pad: { throttle: 0, brake: 0 } });

  const driverTargets = () => {
    const t = targets.current;
    return { throttle: Math.max(t.pointer.throttle, t.key.throttle, t.pad.throttle), brake: Math.max(t.pointer.brake, t.key.brake, t.pad.brake) };
  };

  const clockRef = useRef<SimClock | null>(null);
  if (clockRef.current === null) clockRef.current = new SimClock({ stepS: FIXED_DT, maxOwedS: MAX_CATCH_UP_S });
  const schedulerRef = useRef<DriveScheduler | null>(null);
  if (schedulerRef.current === null) schedulerRef.current = new DriveScheduler(clockRef.current, (input) => loopRef.current!.step(input), FIXED_DT, (input) => loopRef.current!.setDriverInput(input));
  const lateRef = useRef(onLateRefusal);
  useEffect(() => {
    lateRef.current = onLateRefusal;
  });

  if (loopRef.current === null || loopRef.current.vehicle !== vehicle) {
    const prev = loopRef.current;
    // A new session is a new timeline: wall time owed to the old car is not replayed into the new one.
    if (prev) schedulerRef.current.restart(performance.now(), driverTargets());
    // A new car (or tuning) starts a new session: Auto Drive and cruise are off, the set speed is cleared.
    const setting = prev ? prev.trafficSetting : (initialTraffic ?? { mode: 'off' as const, seed: DEFAULT_TRAFFIC_SEED, road: defaultRoad() });
    // The new session starts from the pedals the driver is holding now, so a brake held across the change
    // refuses Auto Drive, SET and RESUME before the first step (not only after the next frame).
    const driver = driverTargets();
    const next = new LiveDriveLoop(vehicle, shiftMode, {
      trafficMode: setting.mode,
      seed: setting.seed,
      road: setting.road,
      disengaged: prev?.automated ? 'vehicle' : undefined,
      driver,
      // The global gap setting carries over to the new car (resolved for it: its Default may differ).
      gap,
    });
    if (prev) {
      // Keep what the driver's feet are doing, never automated requests.
      next.applied.throttle = prev.automated ? Math.min(prev.applied.throttle, driver.throttle) : prev.applied.throttle;
      next.applied.brake = prev.automated ? Math.min(prev.applied.brake, driver.brake) : prev.applied.brake;
    }
    // A new session starts with the current (saved) gearbox settings before its first step. Later changes are
    // commands at their logical time (see the effects below), not writes during render: a render can happen
    // while the simulation still owes steps from before the change.
    next.sim.driveMode = driveMode;
    // Electric cars with a simulated stepped gearbox (e.g. N e-Shift): Live Drive only, off unless chosen.
    next.sim.setVirtualShift(virtualShift);
    loopRef.current = next;
  }
  const loop = loopRef.current;

  const [snapshot, setSnapshot] = useState<DriveSnapshot>(() => snapshotOf(loop));
  const refresh = useCallback(() => setSnapshot(snapshotOf(loopRef.current!)), []);

  useEffect(() => {
    const clock = clockRef.current!;
    const scheduler = schedulerRef.current!;
    const now = () => performance.now();
    let disposed = false;
    let raf = 0;
    let continuing = false;
    clock.accrue(now());
    const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
    // Advance the simulation by the wall time owed, within a budget; keep going in a follow-up task if needed.
    const work = (budgetMs: number) => {
      if (disposed) return;
      // Each step reads the pedals in effect at its own logical time (see DriveScheduler).
      const { more } = scheduler.work(now, budgetMs);
      if (more && !continuing) {
        continuing = true;
        if (channel) channel.port2.postMessage(0);
        else setTimeout(onContinue, 0);
      }
    };
    const onContinue = () => {
      continuing = false;
      work(TASK_BUDGET_MS);
    };
    if (channel) channel.port1.onmessage = onContinue;
    const frame = () => {
      work(FRAME_BUDGET_MS);
      setSnapshot(snapshotOf(loopRef.current!));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    // Animation frames stop in a hidden tab; this keeps the simulation going (throttled by the browser).
    const timer = setInterval(() => work(TASK_BUDGET_MS), BACKGROUND_TICK_MS);
    // Back in view, unfrozen or refocused: bring the simulation up to date and show it at once.
    const wake = () => {
      work(TASK_BUDGET_MS);
      setSnapshot(snapshotOf(loopRef.current!));
    };
    document.addEventListener('visibilitychange', wake);
    document.addEventListener('resume', wake);
    window.addEventListener('pageshow', wake);
    window.addEventListener('focus', wake);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      document.removeEventListener('resume', wake);
      window.removeEventListener('pageshow', wake);
      window.removeEventListener('focus', wake);
      if (channel) {
        channel.port1.onmessage = null;
        channel.port1.close();
        channel.port2.close();
      }
    };
  }, []);

  const setPedal = useCallback(
    (source: InputSource, pedal: 'throttle' | 'brake', value: number) => {
      const v = Math.min(1, Math.max(0, value));
      targets.current[source][pedal] = v;
      const t = targets.current;
      const driver = { throttle: Math.max(t.pointer.throttle, t.key.throttle, t.pad.throttle), brake: Math.max(t.pointer.brake, t.key.brake, t.pad.brake) };
      schedulerRef.current!.input(performance.now(), driver);
      loopRef.current!.setDriverInput(driver);
      // The brake cancels Auto Drive and cruise the moment it is touched, even for a tap shorter than a frame.
      // While a backlog is still being caught up, the press belongs after it: the step at its logical time cancels.
      if (pedal === 'brake' && v > BRAKE_CANCEL && loopRef.current!.automated && !schedulerRef.current!.backlogged) {
        loopRef.current!.disengage('brake');
        refresh();
      }
    },
    [refresh],
  );

  /**
   * Focus lost or app hidden: release every held manual control (keys, touch, focused-pedal keys and
   * controllers) so nothing stale drives on while the page is away. Auto Drive and cruise stay as they
   * are: the simulation keeps running in the background and normal conditions (the brake, an explicit
   * cancel) still switch them off.
   */
  const releaseInputs = useCallback(() => {
    const t = targets.current;
    t.pointer.throttle = t.pointer.brake = t.key.throttle = t.key.brake = t.pad.throttle = t.pad.brake = 0;
    schedulerRef.current!.input(performance.now(), { throttle: 0, brake: 0 });
    loopRef.current!.setDriverInput({ throttle: 0, brake: 0 });
    refresh();
  }, [refresh]);

  /**
   * Run a command at its logical time (now). With no backlog it runs at once and its result is returned;
   * while the simulation is still catching up it is queued, the provisional result is returned, and a
   * refusal when it does run is reported through `onLateRefusal`.
   */
  const timed = useCallback(<R,>(run: () => R, provisional: R, refusal: (r: R) => LateRefusal | null): R => {
    let immediate = true;
    let result = provisional;
    schedulerRef.current!.command(performance.now(), () => {
      const r = run();
      if (immediate) result = r;
      else {
        const late = refusal(r);
        if (late) lateRef.current?.(late);
      }
    }, () => performance.now());
    immediate = false;
    refresh();
    return result;
  }, [refresh]);

  /** Paddle request. Paddles always select manual (the view switches its mode too), so it applies before the next step. */
  const shift = useCallback((direction: 1 | -1): ShiftRequestResult =>
    timed(() => {
      const sim = loopRef.current!.sim;
      sim.shiftMode = 'manual';
      return sim.requestShift(direction);
    }, { ok: true }, (r) => (r.ok ? null : { action: 'shift', message: r.reason })), [timed]);
  /** Boost button (e.g. N Grin Boost). */
  const boost = useCallback((): ShiftRequestResult =>
    timed(() => loopRef.current!.sim.requestBoost(), { ok: true }, (r) => (r.ok ? null : { action: 'boost', message: r.reason })), [timed]);

  /** Reset starts a new timeline: the backlog and anything queued for it are dropped. */
  const reset = useCallback(() => {
    schedulerRef.current!.restart(performance.now(), driverTargets());
    loopRef.current!.reset();
    refresh();
  }, [refresh]);

  /** Switch Auto Drive on or off. Returns false if it could not be switched on (driver braking). */
  const setAutoDrive = useCallback(
    (on: boolean, reason: DisengageReason = 'switch'): boolean =>
      timed(() => {
        const l = loopRef.current!;
        let ok = true;
        if (on) ok = l.engage();
        else if (l.autoDriveEngaged || reason !== 'switch') l.disengage(reason);
        return ok;
      }, true, (ok) => (ok ? null : { action: 'autoDrive' })),
    [timed],
  );

  /**
   * Toggle Auto Drive. Switching it on with traffic off also starts sparse
   * traffic, so there is something to follow. Returns the new state, or
   * 'refused' while the driver is braking ('queued' while catching up).
   */
  const toggleAutoDrive = useCallback((): 'on' | 'off' | 'refused' | 'neutral' | 'queued' =>
    timed((): 'on' | 'off' | 'refused' | 'neutral' | 'queued' => {
      const l = loopRef.current!;
      if (l.autoDriveEngaged) {
        l.disengage('switch');
        return 'off';
      }
      // Nothing can drive in neutral: Auto Drive needs a drive position first.
      if (l.sim.neutral) return 'neutral';
      if (l.engage()) {
        if (l.trafficSetting.mode === 'off') l.setTraffic('sparse');
        return 'on';
      }
      return 'refused';
    }, 'queued', (r) => (r === 'refused' ? { action: 'autoDrive' } : r === 'neutral' ? { action: 'autoDrive', message: NEUTRAL_REFUSAL } : null)), [timed]);

  /** Gear selector N on or off (any speed), at its logical time. */
  const setNeutral = useCallback(
    (on: boolean): CommandResult => timed(() => loopRef.current!.setNeutral(on), { ok: true }, (r) => (r.ok ? null : { action: 'neutral', message: r.message })),
    [timed],
  );

  const command = useCallback(
    (run: (l: LiveDriveLoop) => CommandResult | void, action: LateRefusal['action'] = 'traffic'): CommandResult =>
      timed(() => run(loopRef.current!) ?? { ok: true }, { ok: true }, (r) => (r.ok ? null : { action, message: r.message })),
    [timed],
  );

  const setTraffic = useCallback((mode: TrafficMode, seed?: number) => command((l) => l.setTraffic(mode, seed)), [command]);
  const setSeed = useCallback((seed: number) => command((l) => l.setSeed(seed)), [command]);
  const setRoad = useCallback((road: RoadSettings) => command((l) => l.setRoad(road)), [command]);
  const changeLane = useCallback((direction: -1 | 1) => command((l) => l.requestLaneChange(direction), 'lane'), [command]);
  const cruise = useCallback(
    (action: 'set' | 'up' | 'down' | 'cancel' | 'resume') =>
      command((l) =>
        action === 'set' ? l.cruiseSet() : action === 'up' ? l.cruiseAdjust(1) : action === 'down' ? l.cruiseAdjust(-1) : action === 'cancel' ? l.cruiseCancel() : l.cruiseResume(),
      'cruise'),
    [command],
  );

  const runSamples = useCallback((): readonly TraceSample[] => loopRef.current!.timer.samples, []);

  // A changed gap setting applies to the running session at its logical time (blending in while following).
  const gapKey = policyKey(gap);
  const gapRef = useRef(gap);
  useEffect(() => {
    gapRef.current = gap;
  });
  useEffect(() => {
    command((l) => l.setGapPolicy(gapRef.current));
  }, [gapKey, command]);

  // Auto / Manual, Normal / Sport and the simulated gears change at their logical time too (Codex P3
  // drive_mode_applies_before_logical_input_time): steps still owed from before keep the previous setting, so the
  // gear history does not depend on how frames were delivered. No backlog: they apply at once, as before.
  useEffect(() => {
    command((l) => {
      l.sim.shiftMode = shiftMode;
    });
  }, [shiftMode, command]);
  useEffect(() => {
    command((l) => {
      l.sim.driveMode = driveMode;
    });
  }, [driveMode, command]);
  useEffect(() => {
    command((l) => l.sim.setVirtualShift(virtualShift));
  }, [virtualShift, command]);

  return { snapshot, setPedal, releaseInputs, shift, boost, reset, runSamples, setAutoDrive, toggleAutoDrive, setNeutral, setTraffic, setSeed, setRoad, changeLane, cruise };
}
