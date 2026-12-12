import { ATMOSPHERE_BAR, FIXED_DT, GRAVITY, MAX_BRAKE_G, TRACTION_CONTROL_EFFICIENCY } from './constants';
import { engineTorque, frictionTorque, idleThrottle, stepManifold } from './engine';
import { electricOutput } from './electric';
import { aeroDragN, axleLoads, axleTractionForce, rollingResistanceN, tractionLimitN } from './forces';
import { DOWNSHIFT_CONFIRM_S, autoShiftTarget, ecoFloorRpm, manualStallProtection, type DriveMode, type ShiftContext } from './gearbox';
import { torqueConverterTorques } from './torqueConverter';
import type { DriverInput, ShiftMode, SimBoost, SimElectric, SimState, SimVehicle } from './types';
import { clamp, lerp, radSToRpm, rpmToRadS, smoothstep } from './units';

export interface ShiftRequestResult {
  ok: boolean;
  reason?: string;
}

const MIN_ENGINE_RPM = 300;

/**
 * Neutral (Live Drive's N): the pedal asks for an engine speed, idle at rest to just past the rev limiter with the
 * pedal floored (so a held pedal bounces on the limiter), on a curve: pedal^NEUTRAL_PEDAL_EXP of the span.
 */
const NEUTRAL_PEDAL_EXP = 1.2;
/** The governor opens the throttle by this share per rpm below the asked-for speed (full throttle 1,200 rpm below). */
const NEUTRAL_GOVERNOR_RPM = 1200;
/** At or above this pedal there is no governor: wide open throttle against the rev limiter. */
const NEUTRAL_FLOORED = 0.98;
/**
 * Below this road speed, drive selected from N waits for the engine to come back near idle (with the throttle held
 * closed meanwhile, whatever the pedal), so a revved engine is never dropped into gear, m/s.
 */
export const NEUTRAL_ENGAGE_GUARD_MS = 2;
/** …within this much of idle, rpm. */
export const NEUTRAL_ENGAGE_RPM_ABOVE_IDLE = 800;

/** Engine speed the pedal asks for in neutral. */
export function neutralTargetRpm(idleRpm: number, revLimitRpm: number, pedal: number): number {
  return idleRpm + (revLimitRpm + 300 - idleRpm) * clamp(pedal, 0, 1) ** NEUTRAL_PEDAL_EXP;
}

/**
 * Manual / single-clutch shift envelope: drive torque ramps out over the first
 * 12 % of the shift as the clutch opens, is zero while it is open, and ramps
 * back in over the last 20 % as it re-engages.
 */
function interruptFactor(p: number): number {
  if (p < 0.12) return 1 - p / 0.12;
  if (p > 0.8) return (p - 0.8) / 0.2;
  return 0;
}

/**
 * Simulated shift on an electric car (N e-Shift): the controller pulls torque
 * down to 20 % over the first 15 % of the change and then restores it in one
 * step at the end — the "jolt" Hyundai describes.
 */
export function virtualShiftFactor(p: number): number {
  if (p >= 1) return 1;
  if (p < 0.15) return 1 - (0.8 * p) / 0.15;
  return 0.2;
}

export function initialState(vehicle: SimVehicle): SimState {
  return {
    time: 0,
    distance: 0,
    speed: 0,
    accel: 0,
    accelFiltered: 0,
    engineRpm: vehicle.electric ? 0 : vehicle.engine.idleRpm,
    gear: 1,
    shift: null,
    coupling: vehicle.electric ? 'locked' : 'slipping',
    clutchOpen: false,
    manifoldBar: 0.35,
    engineTorqueNm: 0,
    driveForceN: 0,
    fuelCut: false,
    tractionLimited: false,
    speedLimited: false,
    throttle: 0,
    brake: 0,
    timeSinceShift: 10,
    clutchEngage: 0,
    fuelCutTime: 0,
    motorPowerKw: 0,
    boostS: 0,
    boostUsed: false,
    boostRecoveryS: 0,
    launchCooldownS: 0,
    launchPrimed: false,
    cvtRatio: vehicle.transmission.cvt?.ratioLow ?? 1,
    cvtStepping: false,
  };
}

/**
 * Longitudinal vehicle simulator.
 *
 * Deterministic: advance it only with fixed time steps (FIXED_DT). The same
 * inputs always produce the same trajectory, independent of display frame rate.
 *
 * Each step:
 *  1. gearbox decisions (auto schedule or manual stall protection)
 *  2. shift progress (ratio blend + torque dip)
 *  3. throttle processing (speed limiter, idle control)
 *  4. manifold pressure → engine torque
 *  5. coupling: locked, torque converter slip, or launch-clutch slip
 *  6. wheel force, traction limit with weight transfer
 *  7. resistances (aero, rolling, brakes) and semi-implicit Euler integration
 */
/** Two-speed electric axle in Normal: a pedal at least this deep (below the change speed) asks for first gear. */
const TWO_SPEED_FIRST_PEDAL = 0.8;
/** …and below this pedal (held a second) it returns to second. */
const TWO_SPEED_SECOND_PEDAL = 0.45;

export class VehicleSimulator {
  readonly vehicle: SimVehicle;
  shiftMode: ShiftMode;
  /** Global drive mode: Normal (economy gear choice) or Sport (holds gears). Full throttle is the same in both. */
  driveMode: DriveMode = 'normal';
  state: SimState;

  private virtualOn = false;
  /** N e-Shift requested but paused while a boost runs (Hyundai: NGB deactivates it; it returns afterwards). */
  private virtualSuspended = false;
  /**
   * Launch control was invalidated (N e-Shift switched on) while the driver may still be holding the
   * brake and full accelerator: no new prime until the accelerator lifts or the brake is released.
   */
  private launchRearm = false;
  /**
   * CVT: `gear` holds a paddle-commanded step (manual), so further requests
   * step on from it even while the pulleys are still moving. Cleared whenever
   * the automatic ratio control runs, so the first request after Auto starts
   * from the step nearest the actual ratio.
   */
  private cvtCommanded = false;
  /** How long the automatic has been asking for a part-throttle downshift without making it, s. */
  private downAskS = 0;
  /** Gear selector in N (Live Drive): nothing drives the wheels; the engine revs freely. */
  private neutralOn = false;
  /** Drive was selected from N near standstill with the engine still revving: engaged once it is back near idle. */
  private driveWanted = false;

  constructor(vehicle: SimVehicle, shiftMode: ShiftMode = 'auto') {
    this.vehicle = vehicle;
    this.shiftMode = shiftMode;
    this.state = initialState(vehicle);
  }

  reset(): void {
    this.state = initialState(this.vehicle);
    this.downAskS = 0;
    this.neutralOn = false;
    this.driveWanted = false;
    this.virtualSuspended = false;
    this.cvtCommanded = false;
    this.launchRearm = false;
    if (this.virtualOn) this.state.engineRpm = this.vehicle.electric!.virtualShift!.idleRpm;
  }

  /** Gear selector in N: the engine (or motors) do not drive the wheels; the car coasts and the engine revs freely. */
  get neutral(): boolean {
    return this.neutralOn;
  }

  /** Drive selected from N and waiting for the engine to come back towards idle (near standstill). */
  get engagingDrive(): boolean {
    return this.driveWanted;
  }

  /**
   * Select N or leave it (to D or M, as `shiftMode` says), at any speed. Leaving it picks the gear for the road
   * speed and lets the converter or clutch take up the difference in speed. Near standstill a revved engine is
   * never dropped into gear (as an automatic's TCU and Toyota's Drive-Start Control prevent): drive is engaged once
   * the engine is back within 800 rpm of idle, and until then the throttle stays closed whatever the pedal does,
   * so the revs come straight down. Never refused.
   */
  setNeutral(on: boolean): ShiftRequestResult {
    const s = this.state;
    if (on) {
      this.driveWanted = false;
      if (this.neutralOn) return { ok: true };
      this.neutralOn = true;
      s.shift = null;
      s.clutchOpen = false;
      if (!this.vehicle.electric) s.coupling = 'slipping';
      return { ok: true };
    }
    if (!this.neutralOn) return { ok: true };
    this.driveWanted = true;
    this.tryLeaveNeutral();
    return { ok: true };
  }

  /** Complete a pending selection of drive when it is safe (see `setNeutral`). */
  private tryLeaveNeutral(): void {
    const s = this.state;
    const v = this.vehicle;
    if (!this.driveWanted) return;
    if (s.speed < NEUTRAL_ENGAGE_GUARD_MS && !v.electric && s.engineRpm > v.engine.idleRpm + NEUTRAL_ENGAGE_RPM_ABOVE_IDLE) return;
    this.driveWanted = false;
    this.neutralOn = false;
    s.shift = null;
    s.timeSinceShift = 0;
    this.downAskS = 0;
    if (!v.electric || this.virtualActive) s.gear = this.gearForSpeed();
    if (!v.electric) {
      s.coupling = 'slipping';
      s.clutchEngage = v.transmission.launchClutch?.driverEngageS ? 0 : 1;
    }
  }

  /** Gear to take from neutral at the current road speed: the lowest that keeps the engine clear of its upshift point. */
  private gearForSpeed(): number {
    const s = this.state;
    if (s.speed < 0.8) return 1;
    const gb = this.gearbox;
    const n = gb.overallRatios.length;
    let g = 1;
    while (g < n && this.inputRpmInGear(g) > 0.85 * gb.wotUpshiftRpm[g - 1]) g++;
    return g;
  }

  /** Whether an electric car's simulated stepped gearbox (e.g. N e-Shift) is switched on. */
  get virtualShift(): boolean {
    return this.virtualOn;
  }

  /** Switched on but paused while a boost runs; the simulated gears return when it ends. */
  get virtualShiftSuspended(): boolean {
    return this.virtualOn && this.virtualSuspended;
  }

  /** The simulated gearbox is switched on and not paused. */
  private get virtualActive(): boolean {
    return this.virtualOn && !this.virtualSuspended;
  }

  /**
   * Switch an electric car's simulated stepped gearbox on or off (Live Drive only).
   * Switching on picks the virtual gear that keeps the virtual rpm under redline;
   * switching off returns to the real reduction. No-op for cars without one.
   */
  setVirtualShift(on: boolean): void {
    const vs = this.vehicle.electric?.virtualShift;
    const next = on && !!vs;
    if (next === this.virtualOn) return;
    this.virtualOn = next;
    this.virtualSuspended = next && this.state.boostS > 0;
    if (next) {
      // Launch control is unavailable while N e-Shift operates: drop any prime, and do not re-prime from the
      // same brake-and-accelerator hold if the driver switches it off again before lifting or releasing.
      this.state.launchPrimed = false;
      this.launchRearm = true;
    }
    this.selectGearbox();
  }

  /** Re-enter the real reduction or the simulated gears (picking the gear that keeps the simulated rpm under redline). */
  private selectGearbox(): void {
    const vs = this.vehicle.electric?.virtualShift;
    const s = this.state;
    s.shift = null;
    s.timeSinceShift = 0;
    s.fuelCut = false;
    s.fuelCutTime = 0;
    if (!this.virtualActive || !vs) {
      s.gear = 1;
      return;
    }
    const n = vs.transmission.overallRatios.length;
    let g = 1;
    while (g < n && this.inputRpmInGear(g) > vs.redlineRpm * 0.95) g++;
    s.gear = g;
    s.engineRpm = Math.max(vs.idleRpm, this.inputRpmInGear(g));
  }

  /** The transmission the driver's gears refer to (virtual gears while simulated shifting is on). */
  private get gearbox() {
    return this.virtualActive ? this.vehicle.electric!.virtualShift!.transmission : this.vehicle.transmission;
  }

  get gearCount(): number {
    return this.gearbox.overallRatios.length;
  }

  /** Gearbox input-shaft rpm (virtual engine rpm while simulated shifting is on) for a gear at the current road speed. */
  inputRpmInGear(gear: number): number {
    const wheelOmega = this.state.speed / this.vehicle.wheelRadiusM;
    return radSToRpm(wheelOmega * this.gearbox.overallRatios[gear - 1]);
  }

  /** Manual paddle request. Downshifts are refused if they would over-rev the engine. */
  requestShift(direction: 1 | -1): ShiftRequestResult {
    const s = this.state;
    if (this.neutralOn) return { ok: false, reason: 'In neutral: select drive (N) first' };
    if (s.shift) return { ok: false, reason: 'Shift in progress' };
    const cvt = this.vehicle.transmission.cvt;
    if (cvt && !this.virtualActive && cvt.simulatedSteps === false) return { ok: false, reason: 'Continuous e-CVT: no gears to select' };
    if (cvt && !this.virtualActive) {
      // Paddles command a simulated step. Repeated requests step on from the
      // commanded step (the pulleys follow at the step rate); the first request
      // after Auto starts from the step nearest the current ratio.
      const steps = this.vehicle.transmission.gearRatios;
      let g = 1;
      if (this.cvtCommanded) g = s.gear;
      else {
        steps.forEach((r, i) => {
          if (Math.abs(r - s.cvtRatio) < Math.abs(steps[g - 1] - s.cvtRatio)) g = i + 1;
        });
      }
      const to = g + direction;
      if (to < 1) return { ok: false, reason: 'Already in 1st' };
      if (to > steps.length) return { ok: false, reason: 'Already in top gear' };
      if (direction < 0 && this.inputRpmInGear(to) > this.vehicle.engine.revLimitRpm - 100) return { ok: false, reason: 'Over-rev protection' };
      s.gear = to;
      s.timeSinceShift = 0;
      this.cvtCommanded = true;
      return { ok: true };
    }
    const target = s.gear + direction;
    if (target < 1) return { ok: false, reason: 'Already in 1st' };
    if (target > this.gearCount) return { ok: false, reason: 'Already in top gear' };
    const limit = this.virtualActive ? this.vehicle.electric!.virtualShift!.revLimitRpm : this.vehicle.engine.revLimitRpm;
    if (direction < 0 && this.inputRpmInGear(target) > limit - 100) {
      return { ok: false, reason: 'Over-rev protection' };
    }
    this.startShift(target);
    return { ok: true };
  }

  /**
   * Boost button (e.g. Hyundai N Grin Boost): starts the published boost for
   * its duration. Refused while it runs and during its recovery time.
   */
  requestBoost(): ShiftRequestResult {
    const b = this.vehicle.electric?.boost;
    const s = this.state;
    if (!b || b.trigger !== 'driver') return { ok: false, reason: 'No boost button on this car' };
    if (s.boostS > 0) return { ok: false, reason: 'Boost already running' };
    if (s.boostRecoveryS > 0) return { ok: false, reason: `Boost recovering — ready in ${Math.ceil(s.boostRecoveryS - 1e-6)} s` };
    this.startBoost(b);
    return { ok: true };
  }

  private startBoost(b: SimBoost): void {
    const s = this.state;
    s.boostS = b.durationS;
    s.boostUsed = true;
    s.launchPrimed = false;
    if (this.virtualActive) {
      this.virtualSuspended = true;
      this.selectGearbox();
    }
  }

  /** A part-throttle downshift is made once it has been asked for steadily (see DOWNSHIFT_CONFIRM_S). */
  private confirmDownshift(target: number | null, throttle: number, dt: number): number | null {
    const s = this.state;
    if (target !== null && target < s.gear && throttle >= 0.1 && throttle < 0.85) {
      this.downAskS += dt;
      return this.downAskS >= DOWNSHIFT_CONFIRM_S[this.driveMode] ? target : null;
    }
    this.downAskS = 0;
    return target;
  }

  private startShift(target: number): void {
    const s = this.state;
    const t = this.gearbox;
    const up = target > s.gear;
    const steps = Math.abs(target - s.gear);
    // Skip-shifts take a little longer than single steps.
    const base = up ? t.upshiftTimeS : t.downshiftTimeS;
    s.shift = { from: s.gear, to: target, elapsed: 0, duration: base * (1 + 0.15 * (steps - 1)) };
    s.gear = target;
    s.timeSinceShift = 0;
    this.downAskS = 0;
  }

  /** Run whole fixed steps covering `seconds`. */
  advance(seconds: number, input: DriverInput): void {
    const steps = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < steps; i++) this.step(FIXED_DT, input);
  }

  step(dt: number, input: DriverInput): void {
    if (this.driveWanted) this.tryLeaveNeutral();
    if (this.vehicle.electric) {
      this.stepElectric(dt, input);
      return;
    }
    const v = this.vehicle;
    const s = this.state;
    const e = v.engine;
    const tr = v.transmission;
    const r = v.wheelRadiusM;
    const throttleCmd = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const wheelOmega = s.speed / r;
    const neutral = this.neutralOn;

    // 1. Gearbox decisions (a CVT runs its own ratio control; in neutral the gearbox waits) --------------
    let ratio: number;
    let torqueFactor = 1;
    if (tr.cvt) {
      ratio = this.stepCvtRatio(dt, neutral ? 0 : throttleCmd, brake, wheelOmega);
    } else if (neutral) {
      s.timeSinceShift += dt;
      ratio = tr.overallRatios[s.gear - 1];
    } else {
    s.timeSinceShift += dt;
    if (!s.shift) {
      if (s.speed < 0.8 && s.gear !== 1) {
        s.gear = 1; // come to rest in first
      } else {
        const inputRpmNow = radSToRpm(wheelOmega * tr.overallRatios[s.gear - 1]);
        const gearNow = s.gear;
        const ctx: ShiftContext = {
          gear: gearNow,
          inputRpm: inputRpmNow,
          throttle: throttleCmd,
          timeSinceShift: s.timeSinceShift,
          idleRpm: e.idleRpm,
          mode: this.driveMode,
          brake,
          floorRpm: ecoFloorRpm(e.idleRpm),
          // The engine torque this pedal asks for now (steady state: the pedal is a torque request), carried to
          // another gear at the same wheel torque, as a pedal there.
          loadIn: (g) => {
            const f0 = frictionTorque(e, inputRpmNow);
            const torqueNow = f0 + throttleCmd * (e.torque.at(inputRpmNow) - f0);
            const rpm = (inputRpmNow * tr.overallRatios[g - 1]) / tr.overallRatios[gearNow - 1];
            const need = (torqueNow * tr.overallRatios[gearNow - 1]) / tr.overallRatios[g - 1];
            const f = frictionTorque(e, rpm);
            return clamp((need - f) / Math.max(1, e.torque.at(rpm) - f), 0, 2);
          },
        };
        let target = this.shiftMode === 'auto' ? this.confirmDownshift(autoShiftTarget(tr, ctx), throttleCmd, dt) : manualStallProtection(ctx);
        // TCU protection: if the engine has been held on the limiter (e.g. converter
        // slip in 1st), upshift rather than bounce indefinitely.
        if (this.shiftMode === 'auto' && target === null && s.fuelCutTime > 0.4 && s.gear < this.gearCount) target = s.gear + 1;
        if (target !== null && target !== s.gear) this.startShift(target);
      }
    }

    // 2. Shift progress ------------------------------------------------------
    ratio = tr.overallRatios[s.gear - 1];
    if (s.shift) {
      const sh = s.shift;
      sh.elapsed += dt;
      const p = Math.min(1, sh.elapsed / sh.duration);
      ratio = lerp(tr.overallRatios[sh.from - 1], tr.overallRatios[sh.to - 1], smoothstep(p));
      torqueFactor = tr.shiftProfile === 'interrupt' ? interruptFactor(p) : 1 - tr.shiftTorqueDip * Math.sin(Math.PI * p);
      if (p >= 1) s.shift = null;
    }
    }
    s.clutchOpen = tr.shiftProfile === 'interrupt' && s.shift !== null && torqueFactor < 1;
    const inputOmega = wheelOmega * ratio;
    const inputRpm = radSToRpm(inputOmega);

    // 3. Throttle processing -----------------------------------------------
    let throttle = throttleCmd;
    s.speedLimited = false;
    if (neutral) {
      // The pedal asks for an engine speed (a rev governor); floored, it holds the engine on the limiter. While drive
      // waits to engage, the throttle stays closed so the revs come down.
      const target = neutralTargetRpm(e.idleRpm, e.revLimitRpm, this.driveWanted ? 0 : throttleCmd);
      // Floored, the throttle stays wide open and the limiter alone holds the engine (it bounces, loud, as a real one).
      throttle = this.driveWanted ? 0 : throttleCmd >= NEUTRAL_FLOORED ? throttleCmd : Math.min(throttleCmd, clamp((target - s.engineRpm) / NEUTRAL_GOVERNOR_RPM, 0, 1));
    } else if (v.speedLimitMs !== null) {
      const allowed = clamp((v.speedLimitMs - s.speed) / 0.4, 0, 1);
      if (throttle > allowed) {
        throttle = allowed;
        s.speedLimited = true;
      }
    }
    // The driver's demand for hybrid motors (after the speed limiter, before idle control); none in neutral.
    const motorDemand = neutral ? 0 : throttle;
    const stationaryHold = s.speed < 0.3 && brake > 0.2;
    const manual = tr.type === 'manual';
    if (manual && stationaryHold && s.coupling === 'slipping' && !neutral) {
      // Clutch pedal down on the brake: the driver holds the revs at the launch rpm.
      const holdRpm = lerp(e.idleRpm, tr.launchClutch!.brakeHoldRpmLimit, throttleCmd);
      throttle = Math.min(throttle, clamp((holdRpm - s.engineRpm) / 300, 0, 1));
    }
    throttle = Math.max(throttle, idleThrottle(e, s.engineRpm));

    // 4. Manifold pressure and engine torque -------------------------------
    s.manifoldBar = stepManifold(e, s.manifoldBar, s.engineRpm, throttle, dt);
    if (s.engineRpm >= e.revLimitRpm) s.fuelCut = true;
    else if (s.engineRpm < e.revLimitRpm - 150) s.fuelCut = false;
    s.fuelCutTime = s.fuelCut || s.engineRpm > e.revLimitRpm - 160 ? s.fuelCutTime + dt : 0;
    const engineOnlyT = engineTorque(e, s.engineRpm, s.manifoldBar, s.fuelCut);
    s.engineTorqueNm = engineOnlyT;
    // Hybrid input motor (P2 / crank): adds to the engine's torque on the same shaft, within the battery
    // and system limits; cut with the engine at the rev limiter.
    const hy = v.hybrid;
    let inputMotorW = 0;
    let engineT = engineOnlyT;
    if (hy?.inputMotor) {
      const m = hy.inputMotor;
      const w = Math.max(rpmToRadS(s.engineRpm), 1);
      let tm = s.fuelCut || s.engineRpm > m.maxRpm ? 0 : motorDemand * Math.min(m.peakTorqueNm, m.peakPowerW / w);
      tm = Math.min(tm, hy.batteryPowerW / w, Math.max(0, hy.systemPowerW / w - Math.max(0, engineOnlyT)));
      engineT = engineOnlyT + tm;
      inputMotorW = tm * w;
    }

    // 5. Coupling ------------------------------------------------------------
    const engineOmega = rpmToRadS(s.engineRpm);
    let inputTorque: number;
    let engineCoupled = false;

    if (neutral) {
      // Nothing to drive: the engine's torque only spins its own inertia (a converter's drag in N is neglected).
      s.coupling = 'slipping';
      const nextOmega = engineOmega + (engineT / e.inertiaKgM2) * dt;
      s.engineRpm = Math.max(MIN_ENGINE_RPM, radSToRpm(nextOmega));
      inputTorque = 0;
    } else if (tr.torqueConverter) {
      const tc = tr.torqueConverter;
      if (s.coupling === 'slipping') {
        const sr = inputOmega / Math.max(engineOmega, 1);
        if (s.gear >= tc.lockupMinGear && !s.shift && sr > 0.9 && inputRpm > 1100) s.coupling = 'locked';
      } else if (s.gear < tc.lockupMinGear || inputRpm < 1000) {
        s.coupling = 'slipping';
      }
      if (s.coupling === 'locked') {
        engineCoupled = true;
        inputTorque = engineT;
      } else {
        const { pump, turbine } = torqueConverterTorques(tc, engineOmega, inputOmega);
        const nextOmega = engineOmega + ((engineT - pump) / e.inertiaKgM2) * dt;
        s.engineRpm = Math.max(MIN_ENGINE_RPM, radSToRpm(nextOmega));
        inputTorque = turbine;
      }
    } else {
      const lc = tr.launchClutch!;
      if (s.coupling === 'locked' && inputRpm < e.idleRpm * 0.9 && !s.shift) s.coupling = 'slipping';
      if (s.coupling === 'slipping') {
        const slip = engineOmega - inputOmega;
        // A manual driver squeezes the clutch in over `driverEngageS`; a TCU is instant.
        if (lc.driverEngageS > 0) {
          s.clutchEngage =
            throttleCmd < 0.02 || stationaryHold ? 0 : Math.min(1, s.clutchEngage + dt / lc.driverEngageS);
        } else {
          s.clutchEngage = 1;
        }
        let clutchT: number;
        if (slip <= 0) {
          clutchT = 0;
        } else if (throttleCmd < 0.02) {
          clutchT = brake > 0.05 || !lc.creep ? 0 : Math.min(lc.creepTorqueNm, slip * 2); // creep
        } else if (stationaryHold && manual) {
          clutchT = 0; // pedal down while pre-revving
        } else {
          const targetRpm = stationaryHold
            ? lerp(e.idleRpm, lc.brakeHoldRpmLimit, throttleCmd)
            : lerp(e.idleRpm, lc.launchRpm, throttleCmd ** 0.8);
          clutchT = clamp(
            engineT + 3 * (engineOmega - rpmToRadS(targetRpm)),
            0,
            lc.maxClutchTorqueNm * s.clutchEngage,
          );
        }
        const nextOmega = engineOmega + ((engineT - clutchT) / e.inertiaKgM2) * dt;
        s.engineRpm = Math.max(MIN_ENGINE_RPM, radSToRpm(nextOmega));
        inputTorque = clutchT;
        const synced = Math.abs(rpmToRadS(s.engineRpm) - inputOmega) < rpmToRadS(40) && inputRpm >= e.idleRpm;
        // Rolling faster than idle off-throttle: close the clutch for engine braking.
        const coasting = slip <= 0 && throttleCmd < 0.02 && inputRpm > e.idleRpm * 1.1;
        if (synced || coasting) s.coupling = 'locked';
      } else {
        engineCoupled = true;
        inputTorque = engineT;
      }
    }
    if (engineCoupled) s.engineRpm = Math.max(MIN_ENGINE_RPM, inputRpm);

    // 6. Wheel force and traction --------------------------------------------
    const eta = v.drivetrain.efficiency;
    const engineOnlyForce = (inputTorque * ratio * torqueFactor * (inputTorque >= 0 ? eta : 1 / eta)) / r;
    // Hybrid axle motors drive their axle directly; the battery and the system rating cap the total.
    let axleMotorForce = 0;
    let axleMotorW = 0;
    let frontMotorForce = 0;
    if (hy && hy.axleMotors.length > 0 && motorDemand > 0) {
      const wheelW = s.speed / r;
      for (const m of hy.axleMotors) {
        const wm = wheelW * m.reduction;
        if (radSToRpm(wm) > m.maxRpm) continue;
        const tm = motorDemand * Math.min(m.peakTorqueNm, m.peakPowerW / Math.max(wm, 1));
        const f = (tm * m.reduction * hy.axleEfficiency) / r;
        axleMotorForce += f;
        if (m.axle === 'front') frontMotorForce += f;
        axleMotorW += tm * wm;
      }
      const engineW = Math.max(0, engineT * rpmToRadS(s.engineRpm));
      const availW = Math.min(hy.batteryPowerW - inputMotorW, hy.systemPowerW - engineW);
      if (axleMotorW > 1e-9 && availW < axleMotorW) {
        const k = Math.max(0, availW) / axleMotorW;
        axleMotorForce *= k;
        frontMotorForce *= k;
        axleMotorW *= k;
      }
    }
    if (hy) s.motorPowerKw = (inputMotorW + axleMotorW) / 1000;
    const engineForce = engineOnlyForce + axleMotorForce;
    const tractionMax = tractionLimitN(v, s.accelFiltered) * TRACTION_CONTROL_EFFICIENCY;
    let driveForce: number;
    let overGrip: boolean;
    let underGrip: boolean;
    if (hy?.engineFrontShare && engineForce > 0) {
      // Through-the-road hybrid: per-axle grip, each axle carrying its motors and its share of the engine.
      const loads = axleLoads(v, s.accelFiltered);
      const k = v.tireMu * TRACTION_CONTROL_EFFICIENCY;
      driveForce = axleTractionForce(engineOnlyForce, frontMotorForce, axleMotorForce - frontMotorForce, k * loads.front, k * loads.rear, hy.engineFrontShare);
      overGrip = driveForce < engineForce - 1e-9;
      underGrip = false;
    } else {
      driveForce = clamp(engineForce, -tractionMax, tractionMax);
      overGrip = engineForce > tractionMax;
      underGrip = engineForce < -tractionMax;
    }

    // 7. Resistances and integration ------------------------------------------
    const m = v.massKg;
    const brakeForce = brake * Math.min(MAX_BRAKE_G, v.tireMu * 1.05) * m * GRAVITY;
    const resist = aeroDragN(v, s.speed) + rollingResistanceN(v, s.speed) + brakeForce;
    const carMass = m + v.wheelInertiaKgM2 / (r * r);
    // A coupled engine's inertia, reflected through the gearing, is spun up by
    // the engine's own torque. With grip to spare it loads the car (engine-
    // limited); at the grip limit the surplus torque feeds it and only the tire
    // force moves the car (traction-limited). The binding limit is the smaller.
    const engineMass = carMass + (engineCoupled ? (e.inertiaKgM2 * ratio * ratio) / (r * r) : 0);
    const accelEngine = (engineForce - resist) / engineMass;
    const accelTraction = (driveForce - resist) / carMass;
    // Held on the brakes the wheels cannot spin, so traction control stays idle.
    s.tractionLimited = overGrip && accelTraction < accelEngine && !stationaryHold;

    let accel: number;
    if (s.speed <= 1e-6 && driveForce - resist <= 0) {
      accel = 0;
      s.speed = 0;
    } else {
      accel = overGrip ? Math.min(accelEngine, accelTraction) : underGrip ? Math.max(accelEngine, accelTraction) : accelEngine;
      s.speed = Math.max(0, s.speed + accel * dt);
      if (s.speed === 0) accel = 0;
    }
    s.distance += s.speed * dt;
    s.accel = accel;
    s.accelFiltered += (accel - s.accelFiltered) * (1 - Math.exp(-dt / 0.12));
    s.driveForceN = driveForce;
    s.throttle = throttleCmd;
    s.brake = brake;
    s.time += dt;
  }

  /**
   * CVT ratio control (Honda LL-CVT style). Returns the overall ratio.
   * - At rest: the launch (lowest) ratio; the torque converter provides the launch.
   * - Manual (paddles): the selected simulated step, reached at the step rate.
   * - Hard acceleration (throttle ≥ the step-shift threshold): the step-shift
   *   program holds a step while the engine climbs to the step rpm, then moves
   *   to the next step at the step rate; past the last step it holds the hold
   *   rpm continuously. Entering the program picks the step that keeps the
   *   engine under the step rpm (a kickdown).
   * - Otherwise: a part-throttle engine-speed target (or the braking target)
   *   reached at the normal ratio rate, within the pulley span.
   * `gear` reports the nearest simulated step for display.
   */
  private stepCvtRatio(dt: number, throttle: number, brake: number, wheelOmega: number): number {
    const s = this.state;
    const tr = this.vehicle.transmission;
    const c = tr.cvt!;
    const fd = tr.finalDrive[0];
    const steps = tr.gearRatios;
    const n = steps.length;
    const wheelRpm = radSToRpm(wheelOmega);
    const rpmAt = (pulley: number) => wheelRpm * pulley * fd;
    s.timeSinceShift += dt;
    s.shift = null;
    let target: number;
    let rate = c.ratioRatePerS;
    // A continuous e-CVT has no steps to hold: Manual behaves as the automatic ratio control.
    const manual = this.shiftMode === 'manual' && c.simulatedSteps !== false;
    const stepping = !manual && c.simulatedSteps !== false && throttle >= c.stepThrottle && s.speed >= 0.8;
    if (!manual) this.cvtCommanded = false;
    if (s.speed < 0.8) {
      s.gear = 1;
      target = c.ratioLow;
    } else if (manual) {
      // Stall protection: drop a step before the engine lugs below idle.
      if (s.gear > 1 && rpmAt(steps[s.gear - 1]) < this.vehicle.engine.idleRpm * 1.05) s.gear -= 1;
      target = steps[s.gear - 1];
      rate = c.stepRatePerS;
    } else if (stepping) {
      if (!s.cvtStepping) {
        let g = 1;
        while (g < n && rpmAt(steps[g - 1]) > c.stepUpshiftRpm * 0.98) g++;
        s.gear = g;
      } else if (s.gear < n && rpmAt(steps[s.gear - 1]) >= c.stepUpshiftRpm) {
        s.gear += 1;
        s.timeSinceShift = 0;
      }
      target = steps[s.gear - 1];
      if (s.gear === n) target = Math.min(target, Math.max(c.ratioHigh, c.holdRpm / Math.max(rpmAt(1), 1)));
      rate = c.stepRatePerS;
    } else {
      // A continuous e-CVT spans the whole pedal travel (full throttle reaches the top of the map).
      const span = c.simulatedSteps === false ? 1 : c.stepThrottle;
      const rpmTarget = brake > 0.1 ? c.brakingRpm : lerp(c.partThrottleRpm[0], c.partThrottleRpm[1], Math.min(1, throttle / span) ** 1.5);
      target = clamp(rpmTarget / Math.max(rpmAt(1), 1), c.ratioHigh, c.ratioLow);
    }
    s.cvtStepping = stepping;
    s.cvtRatio = clamp(s.cvtRatio + clamp(target - s.cvtRatio, -rate * dt, rate * dt), c.ratioHigh, c.ratioLow);
    if (!stepping && !manual && s.speed >= 0.8) {
      // Display the nearest simulated step.
      let best = 1;
      steps.forEach((r, i) => {
        if (Math.abs(r - s.cvtRatio) < Math.abs(steps[best - 1] - s.cvtRatio)) best = i + 1;
      });
      s.gear = best;
    }
    return s.cvtRatio * fd;
  }

  /**
   * Battery-electric step: motors per axle (peak torque to base speed, then
   * constant power, fading at max speed), shared system torque/power limits with
   * any published boost, per-axle tire limits under weight transfer, creep, the
   * speed limiter and optional two-speed axles. No clutch, converter or idle.
   */
  private stepElectric(dt: number, input: DriverInput): void {
    const v = this.vehicle;
    const s = this.state;
    const el = v.electric!;
    const tr = v.transmission;
    const throttleCmd = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const twoSpeed = el.motors.find((m) => m.reductions.length > 1);
    if (this.virtualSuspended && s.boostS === 0) {
      this.virtualSuspended = false;
      if (this.virtualOn) this.selectGearbox();
    }
    const vs = this.virtualActive ? el.virtualShift : null;
    if (this.neutralOn) {
      // N: the motors neither drive nor regenerate; the car coasts.
      s.timeSinceShift += dt;
      this.driveElectric(dt, input, 0, brake, s.gear, undefined, 1);
      const primary = this.lastElectric!.motors.find((mo) => mo.axle === 'rear') ?? this.lastElectric!.motors[0];
      s.engineRpm = vs ? vs.idleRpm : primary.rpm;
      s.fuelCut = false;
      s.fuelCutTime = 0;
      return;
    }
    if (vs) {
      this.stepVirtualShift(dt, input, vs);
      return;
    }

    // 1. Two-speed axle schedule (first below the published change speed).
    s.timeSinceShift += dt;
    if (!s.shift && twoSpeed && twoSpeed.upshiftMs !== null) {
      const up = twoSpeed.upshiftMs;
      if (this.driveMode === 'normal' && this.shiftMode === 'auto') {
        // Normal: second gear unless a deep pedal asks for first's thrust (Porsche: first gear is mainly used in
        // Sport and Sport Plus; Normal uses first under a large accelerator input). Full throttle is unchanged:
        // a deep pedal takes first exactly when Sport does (no extra wait after a change), so a rolling kickdown
        // is the same in both modes.
        if (s.speed < 0.8) s.gear = throttleCmd >= TWO_SPEED_FIRST_PEDAL ? 1 : 2;
        else if (s.gear === 2 && throttleCmd >= TWO_SPEED_FIRST_PEDAL && s.speed < up * 0.6) this.startShift(1);
        else if (s.gear === 1 && (s.speed >= up || (throttleCmd < TWO_SPEED_SECOND_PEDAL && s.timeSinceShift > 1))) this.startShift(2);
      } else if (s.speed < 0.8) s.gear = 1;
      else if (s.gear === 1 && s.speed >= up && this.shiftMode === 'auto') this.startShift(2);
      else if (s.gear === 2 && s.speed < up * 0.6 && this.shiftMode === 'auto' && throttleCmd > 0.5) this.startShift(1);
    }
    let torqueFactor = 1;
    let blendTo: { gear: number; f: number } | undefined;
    if (s.shift) {
      const sh = s.shift;
      sh.elapsed += dt;
      const p = Math.min(1, sh.elapsed / sh.duration);
      blendTo = { gear: sh.to, f: smoothstep(p) };
      torqueFactor = 1 - tr.shiftTorqueDip * Math.sin(Math.PI * p);
      if (p >= 1) s.shift = null;
    }
    const gearFrom = s.shift ? s.shift.from : s.gear;

    this.driveElectric(dt, input, throttleCmd, brake, gearFrom, blendTo, torqueFactor);
    const primary = this.lastElectric!.motors.find((mo) => mo.axle === 'rear') ?? this.lastElectric!.motors[0];
    s.engineRpm = primary.rpm;
    s.fuelCut = false;
    s.fuelCutTime = 0;
  }

  /**
   * Electric step with the simulated stepped gearbox (N e-Shift): the virtual
   * gear sets a virtual engine speed for the tach, shift lights and the hard
   * limiter; each change interrupts motor torque and restores it with a jolt.
   * The real single-speed reduction is unchanged.
   */
  private stepVirtualShift(dt: number, input: DriverInput, vs: NonNullable<SimElectric['virtualShift']>): void {
    const s = this.state;
    const vt = vs.transmission;
    const throttleCmd = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    s.timeSinceShift += dt;
    if (!s.shift) {
      if (s.speed < 0.8 && s.gear !== 1) {
        s.gear = 1;
      } else {
        const gearNow = s.gear;
        const ctx: ShiftContext = {
          gear: gearNow,
          inputRpm: this.inputRpmInGear(gearNow),
          throttle: throttleCmd,
          timeSinceShift: s.timeSinceShift,
          idleRpm: vs.idleRpm,
          mode: this.driveMode,
          brake,
          floorRpm: ecoFloorRpm(vs.idleRpm),
          // The motor's torque is the same in every simulated gear: the pedal needed scales with the ratio.
          loadIn: (g) => (throttleCmd * vt.overallRatios[gearNow - 1]) / vt.overallRatios[g - 1],
        };
        let target = this.shiftMode === 'auto' ? this.confirmDownshift(autoShiftTarget(vt, ctx), throttleCmd, dt) : manualStallProtection(ctx);
        if (this.shiftMode === 'auto' && target === null && s.fuelCutTime > 0.4 && s.gear < this.gearCount) target = s.gear + 1;
        if (target !== null && target !== s.gear) this.startShift(target);
      }
    }
    let torqueFactor = 1;
    if (s.shift) {
      const sh = s.shift;
      sh.elapsed += dt;
      const p = Math.min(1, sh.elapsed / sh.duration);
      torqueFactor = virtualShiftFactor(p);
      if (p >= 1) s.shift = null;
    }
    // Hard limiter at the virtual rev limit (150 rpm hysteresis).
    const virtualRpm = this.inputRpmInGear(s.gear);
    if (virtualRpm >= vs.revLimitRpm) s.fuelCut = true;
    else if (virtualRpm < vs.revLimitRpm - 150) s.fuelCut = false;
    s.fuelCutTime = s.fuelCut || virtualRpm > vs.revLimitRpm - 160 ? s.fuelCutTime + dt : 0;
    this.driveElectric(dt, input, s.fuelCut ? 0 : throttleCmd, brake, 1, undefined, torqueFactor);
    s.engineRpm = Math.max(vs.idleRpm, virtualRpm);
    s.throttle = throttleCmd;
  }

  private lastElectric: ReturnType<typeof electricOutput> | null = null;

  /** Shared electric drive: speed limiter, boost, motor output, traction, creep and integration. */
  private driveElectric(
    dt: number,
    input: DriverInput,
    throttleCmd: number,
    brake: number,
    gearFrom: number,
    blendTo: { gear: number; f: number } | undefined,
    torqueFactor: number,
  ): void {
    const v = this.vehicle;
    const s = this.state;
    const el = v.electric!;
    const r = v.wheelRadiusM;

    // 2. Speed limiter.
    let throttle = throttleCmd;
    s.speedLimited = false;
    if (v.speedLimitMs !== null && s.speed > v.speedLimitMs - 0.5) {
      const allowed = clamp((v.speedLimitMs - s.speed) / 0.5, 0, 1);
      if (throttle > allowed) {
        throttle = allowed;
        s.speedLimited = true;
      }
    }
    const stationaryHold = s.speed < 0.3 && brake > 0.2;

    // 3. Published boost. A brake-held full-throttle hold at rest primes a launch
    // (launch-control boosts always; driver boosts when linked to launches and
    // ready); releasing the brake fires it, lifting the accelerator cancels it.
    // The simulated gearbox blocks launch control (as N e-Shift does): switching
    // it on drops a prime, and a prime fires only if launch control is still
    // available at the release.
    const b = el.boost;
    if (b) {
      const full = throttleCmd > 0.9;
      const ready = b.armed && !this.virtualActive && s.boostS === 0 && s.boostRecoveryS === 0 && s.launchCooldownS === 0;
      if (!full) s.launchPrimed = false;
      else if (stationaryHold) s.launchPrimed = ready && !this.launchRearm;
      else if (s.launchPrimed) {
        s.launchPrimed = false;
        if (ready) {
          s.launchCooldownS = b.launchCooldownS;
          this.startBoost(b);
        }
      }
      if (!full || !stationaryHold) this.launchRearm = false;
    }
    const boosting = s.boostS > 0;
    if (boosting) {
      s.boostS = Math.max(0, s.boostS - dt);
      if (s.boostS === 0 && b) s.boostRecoveryS = b.recoveryS;
    } else if (s.boostRecoveryS > 0) s.boostRecoveryS = Math.max(0, s.boostRecoveryS - dt);
    if (s.launchCooldownS > 0) s.launchCooldownS = Math.max(0, s.launchCooldownS - dt);

    // 4. Motor output and per-axle traction.
    const out = electricOutput(v, el, s.speed, throttle, gearFrom, { boosting, blendTo, torqueFactor });
    const loads = axleLoads(v, s.accelFiltered);
    const mu = v.tireMu * TRACTION_CONTROL_EFFICIENCY;
    let front = Math.min(out.front, mu * loads.front);
    let rear = Math.min(out.rear, mu * loads.rear);
    s.tractionLimited = (front < out.front - 1e-6 || rear < out.rear - 1e-6) && !stationaryHold;
    // Creep off the brake at a walking pace, from whichever axle is driven (not in neutral).
    if (el.creep && !this.neutralOn && throttleCmd < 0.02 && brake < 0.05 && s.speed < 2) {
      const creepN = v.massKg * 0.6 * (1 - s.speed / 2);
      if (el.motors.some((m) => m.axle === 'rear')) rear += creepN;
      else front += creepN;
    }
    const driveForce = stationaryHold ? 0 : front + rear;

    // 5. Resistances and integration.
    const m = v.massKg;
    const brakeForce = brake * Math.min(MAX_BRAKE_G, v.tireMu * 1.05) * m * GRAVITY;
    const resist = aeroDragN(v, s.speed) + rollingResistanceN(v, s.speed) + brakeForce;
    const mass = m + (v.wheelInertiaKgM2 + out.reflectedInertiaKgM2) / (r * r);
    let accel: number;
    if (s.speed <= 1e-6 && driveForce - resist <= 0) {
      accel = 0;
      s.speed = 0;
    } else {
      accel = (driveForce - resist) / mass;
      s.speed = Math.max(0, s.speed + accel * dt);
      if (s.speed === 0) accel = 0;
    }
    s.distance += s.speed * dt;
    s.accel = accel;
    s.accelFiltered += (accel - s.accelFiltered) * (1 - Math.exp(-dt / 0.12));
    const primary = out.motors.find((mo) => mo.axle === 'rear') ?? out.motors[0];
    s.engineTorqueNm = primary.torqueNm;
    s.motorPowerKw = out.powerW / 1000;
    s.coupling = 'locked';
    s.clutchOpen = false;
    s.manifoldBar = ATMOSPHERE_BAR;
    s.driveForceN = driveForce;
    s.throttle = clamp(input.throttle, 0, 1);
    s.brake = brake;
    s.time += dt;
    this.lastElectric = out;
  }

  /** Boost gauge reading, bar (negative = vacuum). */
  get boostBar(): number {
    return this.state.manifoldBar - ATMOSPHERE_BAR;
  }
}
