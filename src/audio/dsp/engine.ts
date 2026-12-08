import { bell, Biquad, clamp01, Delay, lerp, OnePole, OnePoleHighpass, PipeComb, smoothingCoeff, smoothstep } from './filters';
import { Noise } from './rng';
import type { Controls, EngineVoicing, Synth } from './types';
import { IDLE_CONTROLS } from './types';

/**
 * Procedural combustion-engine voice.
 *
 * Signal path (per exhaust bank):
 *   firing pulses (one per cylinder event, crank-angle shaped, cycle-to-cycle
 *   variation, pumping-only on overrun) + flow rasp + afterfire
 *   → turbine damping → header and system pipe reflections
 *   → muffler absorption and formants → tailpipe radiation
 * plus induction (airbox pulses and roar), mechanical noise and injector
 * tick, turbo whistle / whoosh / diverter valve, supercharger whine and a
 * gearbox engagement clunk.
 *
 * The harmonics move with rpm while the pipe and muffler resonances stay put,
 * and every pulse varies a little, so a pitch sweep (a downshift) sounds like
 * an engine rather than a pure tone sliding up.
 *
 * Shifts follow the simulation's own timing; their character depends on how
 * the gearbox hands torque over (`gearbox.handoff`) and on the pedal when the
 * shift began (coast, light pedal, kickdown or loaded upshift).
 */

/** Exhaust valve opening after the firing TDC, as a fraction of the cycle. */
const EVO = 140 / 720;
/** Intake event offset from the firing slot. */
const IVO = 380 / 720;
/** Blowdown pulse front (attack) at idle and at full load, s: the steep front is what gives an exhaust its edge. */
const ATTACK_IDLE_S = 0.0003;
const ATTACK_LOAD_S = 0.00017;
const ATTACK_OVERRUN_S = 0.0006;
/** Pulse decay limits, s. */
const DECAY_MIN_S = 0.0004;
const DECAY_MAX_S = 0.007;
const GAS_SPEED_MS = 520;
const ATMOSPHERE = 1.013;

type ShiftKind = 'up-load' | 'up-light' | 'down-coast' | 'down-light' | 'kickdown';

/** Trapezoid window: 0 before a, rises to 1 by b, holds to c, falls to 0 by d. */
function trapezoid(p: number, a: number, b: number, c: number, d: number): number {
  if (p <= a || p >= d) return 0;
  if (p < b) return (p - a) / (b - a);
  if (p <= c) return 1;
  return (d - p) / (d - c);
}

export class EngineSynth implements Synth {
  private readonly fs: number;
  private readonly v: EngineVoicing;
  private readonly noise: Noise;
  private readonly n: number;
  private readonly slotPhase: Float64Array;
  private readonly slotBank: Uint8Array;
  private readonly slotDelay: Float64Array;
  private readonly slotWeight: Float64Array;
  /** Per firing slot: last valve phase (to catch each new event), pulse amplitude and attack/decay states. */
  private readonly prevU: Float64Array;
  private readonly prevW: Float64Array;
  private readonly amp: Float64Array;
  private readonly decayState: Float64Array;
  private readonly attackState: Float64Array;
  private readonly decayK: Float64Array;
  private readonly attackK: Float64Array;
  private readonly intakeDecay: Float64Array;
  private readonly intakeAttack: Float64Array;
  private readonly intakeAmp: Float64Array;
  private readonly crackBank: Float64Array;

  private target: Controls = { ...IDLE_CONTROLS };
  private primed = false;
  private phase = 0;
  private time = 0;
  private rpm = 0;
  private thr = 0;
  private map = 0.3;
  private fill = 0;
  private spool = 0;
  private cut = 0;
  private overrun = false;
  private sinceLift = 10;
  private thrPeak = 0;
  private thrPrev = 0;
  private tipIn = 0;

  // shift state
  private shiftActive = false;
  private shiftFrom = 0;
  private shiftTo = 0;
  private shiftKind: ShiftKind = 'up-load';
  private shiftLoad = 0;
  private shiftT0 = 0;
  private shiftDur = 0.3;
  private blatPending = 0;
  private blatArmed = false;
  private clunkArmed = false;
  private settleArmed = false;
  private pull = 0;

  // envelopes
  private tickEnv = 0;
  private injEnv = 0;
  private clunkEnv = 0;
  private clickEnv = 0;
  private bovEnv = 0;
  private bovSweep = 0;
  private bovCooldown = 0;
  private whistlePhase = 0;
  private scPhase = 0;
  private clunkPhase = 0;
  private clunkSoft = false;
  private flutterPhase = 0;

  // filters
  private readonly raspHp: Biquad[];
  private readonly crackHp: Biquad[];
  private readonly turbineLp: OnePole[];
  private readonly headerComb: PipeComb[];
  private readonly systemComb: PipeComb[];
  private readonly mufflerL: Biquad;
  private readonly mufflerR: Biquad;
  private readonly formantsL: Biquad[];
  private readonly formantsR: Biquad[];
  private readonly tailL: OnePoleHighpass;
  private readonly tailR: OnePoleHighpass;
  private readonly dcL: OnePoleHighpass;
  private readonly dcR: OnePoleHighpass;
  private readonly tipDelay: Delay;
  private readonly airbox: Biquad;
  private readonly roar: Biquad;
  private readonly block: Biquad;
  private readonly tickHp: Biquad;
  private readonly injector: Biquad;
  private readonly whoosh: Biquad;
  private readonly bovBand: Biquad;
  private readonly clickHp: Biquad;
  private readonly whistleJitter: OnePole;
  /** Howl and flap resonances (fixed band-passes added in parallel, so their gain can move per sample without zipper noise). */
  private readonly howlL: Biquad | null;
  private readonly howlR: Biquad | null;
  private readonly flapL: Biquad | null;
  private readonly flapR: Biquad | null;
  private readonly kFlap: number;
  private readonly kHowl: number;
  private howlAmt = 0;
  private flapPos = 0;
  private flapOpen = false;

  // per-sample smoothing coefficients
  private readonly kRpm: number;
  private readonly kThr: number;
  private readonly kMap: number;
  private readonly kSpool: number;
  private readonly kCut: number;
  private readonly dTick: number;
  private readonly dInj: number;
  private readonly dClunk: number;
  private readonly dClunkSoft: number;
  private readonly dClick: number;
  private readonly dBov: number;
  private readonly dSweep: number;
  private readonly dCrack: number;
  private readonly dTip: number;
  private readonly kIntakeDecay: number;
  private readonly kIntakeAttack: number;

  private mufflerHz = -1;

  constructor(voicing: EngineVoicing, sampleRate: number, seed = 1) {
    this.fs = sampleRate;
    this.v = voicing;
    this.noise = new Noise(seed);
    const slots = voicing.slots;
    this.n = slots.length;
    this.slotPhase = Float64Array.from(slots, (s) => s.phase);
    this.slotBank = Uint8Array.from(slots, (s) => s.bank);
    this.slotDelay = Float64Array.from(slots, (s) => s.delayS);
    this.slotWeight = Float64Array.from(slots, (s) => s.weight);
    this.prevU = new Float64Array(this.n);
    this.prevW = new Float64Array(this.n);
    this.amp = new Float64Array(this.n);
    this.decayState = new Float64Array(this.n);
    this.attackState = new Float64Array(this.n);
    this.decayK = new Float64Array(this.n);
    this.attackK = new Float64Array(this.n);
    this.intakeDecay = new Float64Array(this.n);
    this.intakeAttack = new Float64Array(this.n);
    this.intakeAmp = new Float64Array(this.n);
    this.crackBank = new Float64Array(2);

    const fs = sampleRate;
    const banks = [0, 1];
    this.raspHp = banks.map(() => new Biquad(fs, 'highpass', 650, 0.7));
    this.crackHp = banks.map(() => new Biquad(fs, 'highpass', 1400, 0.7));
    this.turbineLp = banks.map(() => new OnePole(fs, lerp(5200, 1500, voicing.turbine)));
    this.headerComb = banks.map((b) => new PipeComb(fs, (2 * voicing.header.lengthM * (1 + 0.04 * b)) / GAS_SPEED_MS, voicing.header.feedback, 2600));
    this.systemComb = banks.map((b) => new PipeComb(fs, (2 * voicing.system.lengthM * (1 - 0.03 * b)) / GAS_SPEED_MS, voicing.system.feedback, 700));
    this.mufflerL = new Biquad(fs, 'lowpass', voicing.muffler.closedHz, voicing.muffler.q);
    this.mufflerR = new Biquad(fs, 'lowpass', voicing.muffler.closedHz, voicing.muffler.q);
    this.formantsL = voicing.formants.map((f) => new Biquad(fs, 'peaking', f.hz, f.q, f.db));
    // The right tip is a slightly different pipe: its formants sit a little higher.
    this.formantsR = voicing.formants.map((f) => new Biquad(fs, 'peaking', f.hz * 1.045, f.q, f.db));
    this.tailL = new OnePoleHighpass(fs, voicing.tailHz);
    this.tailR = new OnePoleHighpass(fs, voicing.tailHz * 1.05);
    this.dcL = new OnePoleHighpass(fs, 18);
    this.dcR = new OnePoleHighpass(fs, 18);
    this.tipDelay = new Delay(fs, 0.00045 + 0.0006 * voicing.width);
    this.airbox = new Biquad(fs, 'bandpass', voicing.intake.hz, 2.4);
    this.roar = new Biquad(fs, 'bandpass', voicing.intake.noiseHz, 0.85);
    this.block = new Biquad(fs, 'bandpass', voicing.mech.hz, 1.4);
    this.tickHp = new Biquad(fs, 'highpass', 3800, 0.8);
    this.injector = new Biquad(fs, 'bandpass', 6300, 7);
    this.whoosh = new Biquad(fs, 'bandpass', 1500, 1.1);
    this.bovBand = new Biquad(fs, 'bandpass', voicing.turbo?.bovHz ?? 2500, 1.6);
    this.clickHp = new Biquad(fs, 'highpass', 2600, 0.7);
    this.whistleJitter = new OnePole(fs, 6);
    const howl = voicing.howl;
    this.howlL = howl ? new Biquad(fs, 'bandpass', howl.hz, howl.q) : null;
    this.howlR = howl ? new Biquad(fs, 'bandpass', howl.hz * 1.03, howl.q) : null;
    const flap = voicing.flap;
    this.flapL = flap ? new Biquad(fs, 'bandpass', flap.hz, flap.q) : null;
    this.flapR = flap ? new Biquad(fs, 'bandpass', flap.hz * 1.04, flap.q) : null;
    // The flap actuator swings in about a tenth of a second.
    this.kFlap = smoothingCoeff(fs, 0.08);
    this.kHowl = smoothingCoeff(fs, 0.03);

    this.kRpm = smoothingCoeff(fs, 0.009);
    this.kThr = smoothingCoeff(fs, 0.014);
    this.kMap = smoothingCoeff(fs, 0.018);
    this.kSpool = smoothingCoeff(fs, 0.06);
    this.kCut = smoothingCoeff(fs, 0.004);
    const decay = (s: number) => Math.exp(-1 / (s * fs));
    this.dTick = decay(0.0006);
    this.dInj = decay(0.0004);
    this.dClunk = decay(0.035);
    this.dClunkSoft = decay(0.07);
    this.dClick = decay(0.0025);
    this.dBov = decay(0.2);
    this.dSweep = decay(0.16);
    this.dCrack = decay(0.005);
    this.dTip = decay(0.09);
    this.kIntakeDecay = decay(0.0022);
    this.kIntakeAttack = decay(0.0007);
  }

  setControls(c: Controls): void {
    this.target = c;
    if (!this.primed) {
      // Start where the car is: no sweep up from 0 rpm when a voice is created (unmute, car change, tab return).
      this.primed = true;
      this.rpm = Math.max(0, c.rpm);
      this.thr = clamp01(c.throttle);
      this.map = Math.max(0.2, c.map);
      this.thrPrev = this.thr;
      this.thrPeak = this.thr;
      this.fill = clamp01((this.map - 0.3) / (Math.max(this.v.maxMapBar, ATMOSPHERE) - 0.3));
      this.spool = this.v.turbo ? clamp01((this.map - ATMOSPHERE) / Math.max(0.05, this.v.maxMapBar - ATMOSPHERE)) : 0;
      this.overrun = c.throttle < 0.03 && c.rpm > this.v.idleRpm * 1.4;
      if (this.v.flap) {
        this.flapOpen = Math.max(this.fill, this.thr) > this.v.flap.openLoad;
        this.flapPos = this.flapOpen ? 1 : 0;
      }
    }
  }

  /** Shift bookkeeping once per block: start/finish and the pedal-dependent kind. */
  private updateShift(): void {
    const c = this.target;
    if (c.shift >= 0 && c.shiftTo !== c.shiftFrom) {
      // A new shift (or one that follows another with no gap) starts its own choreography.
      if (!this.shiftActive || c.shiftFrom !== this.shiftFrom || c.shiftTo !== this.shiftTo) {
        this.shiftFrom = c.shiftFrom;
        this.shiftTo = c.shiftTo;
        this.shiftActive = true;
        const up = c.shiftTo > c.shiftFrom;
        const thr = Math.max(this.thr, c.throttle);
        this.shiftLoad = clamp01(Math.max(this.fill, thr));
        this.shiftKind = up ? (thr > 0.55 ? 'up-load' : 'up-light') : thr >= 0.7 ? 'kickdown' : thr < 0.06 ? 'down-coast' : 'down-light';
        this.shiftDur = Math.max(0.02, c.shiftDuration);
        this.shiftT0 = this.time - clamp01(c.shift) * this.shiftDur;
        this.blatArmed = true;
        this.clunkArmed = true;
        this.settleArmed = true;
      }
    } else if (this.shiftActive) {
      this.shiftActive = false;
      if (this.shiftKind === 'kickdown') this.pull = 1;
    }
  }

  render(left: Float32Array, right: Float32Array, offset: number, count: number): void {
    const v = this.v;
    const c = this.target;
    const fs = this.fs;
    const dt = 1 / fs;
    const noise = this.noise;
    const g = v.gearbox;
    const turbo = v.turbo;
    const sc = v.supercharger;
    this.updateShift();

    // Muffler opens with load (valve / less restriction at high flow): update once per block. A load-opened
    // flap bypasses the rear muffler whatever the rpm.
    const opening = smoothstep(0.25, 1, this.fill) * clamp01(this.rpm / v.redlineRpm + 0.25);
    const mHz = lerp(v.muffler.closedHz, v.muffler.openHz, v.flap ? Math.max(opening, 0.7 * this.flapPos) : opening);
    if (Math.abs(mHz - this.mufflerHz) > 4) {
      this.mufflerHz = mHz;
      this.mufflerL.set(mHz, v.muffler.q);
      this.mufflerR.set(mHz * 1.04, v.muffler.q);
    }
    const sweepHz = (v.turbo?.bovHz ?? 2500) * (0.6 + 0.4 * this.bovSweep);
    this.bovBand.set(sweepHz, 1.6);
    this.whoosh.set(900 + 2300 * this.spool, 1.1);

    const mapFull = Math.max(v.maxMapBar, ATMOSPHERE);
    const boostSpan = Math.max(0.05, mapFull - ATMOSPHERE);
    const targetRpm = Math.max(0, c.rpm);
    const targetThr = clamp01(c.throttle);
    const targetMap = Math.max(0.2, c.map);
    const targetCut = c.fuelCut > 0.5 ? 1 : 0;
    const idle = v.idleRpm;
    const howl = v.howl;
    const flap = v.flap;
    const howlPeak = howl ? 10 ** (howl.db / 20) - 1 : 0;
    const flapPeak = flap ? 10 ** (flap.db / 20) - 1 : 0;
    const flapBroad = flap ? 10 ** (flap.openDb / 20) - 1 : 0;

    for (let i = 0; i < count; i++) {
      this.time += dt;
      this.rpm += (targetRpm - this.rpm) * this.kRpm;
      this.thr += (targetThr - this.thr) * this.kThr;
      this.map += (targetMap - this.map) * this.kMap;
      this.cut += (targetCut - this.cut) * this.kCut;
      const rpm = this.rpm;
      const rev = clamp01(rpm / v.redlineRpm);
      this.fill = clamp01((this.map - 0.3) / (mapFull - 0.3));

      // --- shift choreography -------------------------------------------------
      let cm = 1;
      let blip = 0;
      let rough = 0;
      let thrScale = 1;
      let pitch = 1;
      if (this.shiftActive) {
        const p = clamp01((this.time - this.shiftT0) / this.shiftDur);
        if (this.shiftKind === 'down-light' && p < 0.5 && this.thr > 0.8) this.shiftKind = 'kickdown';
        const load = this.shiftLoad;
        const kind = this.shiftKind;
        const down = kind === 'down-coast' || kind === 'down-light' || kind === 'kickdown';
        switch (g.handoff) {
          case 'converter':
            if (kind === 'up-load') cm = 1 - g.retard * load * Math.sin(Math.PI * p) ** 1.2;
            else if (kind === 'up-light') cm = 1 - 0.3 * g.retard * Math.sin(Math.PI * p);
            break;
          case 'dual-clutch':
          case 'multi-clutch': {
            const longer = g.handoff === 'multi-clutch' ? 1.25 : 1;
            if (kind === 'up-load') {
              // Ignition cut through the clutch swap, blat as it re-lights, short retard recovery.
              cm = 1 - 0.85 * trapezoid(p, 0.03, 0.08, 0.26 * longer, 0.38 * longer) - 0.18 * load * bell(p, 0.62, 0.28);
              if (this.blatArmed && p >= 0.24 * longer) {
                this.blatArmed = false;
                if (g.blat > 0 && load > 0.45) this.blatPending = g.blat > 0.6 ? 3 : 2;
              }
              if (this.clunkArmed && p >= 0.1) this.triggerClunk(0.55 * g.clunk, false);
            } else if (kind === 'up-light') {
              cm = 1 - 0.28 * bell(p, 0.2, 0.16);
              if (this.clunkArmed && p >= 0.12) this.triggerClunk(0.3 * g.clunk, false);
            }
            break;
          }
          case 'single-clutch':
            if (!down) {
              cm = 1 - 0.95 * trapezoid(p, 0.02, 0.08, 0.68, 0.84);
              thrScale = 1 - trapezoid(p, 0.02, 0.08, 0.68, 0.84);
              if (this.blatArmed && p >= 0.76) {
                this.blatArmed = false;
                if (g.blat > 0 && load > 0.45) this.blatPending = 2;
              }
              if (this.clunkArmed && p >= 0.78) this.triggerClunk(g.clunk, false);
            } else {
              thrScale = 1 - trapezoid(p, 0.02, 0.1, 0.7, 0.85);
            }
            break;
          case 'clutch':
            // The driver comes off the throttle while the clutch is open.
            thrScale = 1 - trapezoid(p, 0.03, 0.12, 0.7, 0.9);
            if (!down && this.blatArmed && p >= 0.82) {
              this.blatArmed = false;
              if (g.blat > 0 && load > 0.5) this.blatPending = 1;
            }
            break;
          case 'cvt':
            // Simulated CVT steps: a soft dip on the way up, a small blip on a paddle step down.
            if (!down) cm = 1 - 0.18 * (0.4 + 0.6 * load) * Math.sin(Math.PI * p);
            break;
        }
        if (down) {
          const r = this.revMatch(p, kind, g.handoff);
          cm *= r.cm;
          blip = Math.max(blip, r.blip);
          rough += r.rough;
          pitch = r.pitch;
        }
      }
      if (this.pull > 0.001) {
        rough += 0.25 * this.pull;
        this.pull *= this.dTip;
      }

      // --- driver demand, overrun, turbo state ------------------------------
      // A blip opens part of the remaining throttle on top of the driver's pedal, so a rev match is heard
      // from a light pedal as well as from a coast.
      const thrBase = this.thr * thrScale;
      const thrEff = thrBase + (1 - thrBase) * blip * 0.8;
      const fillBase = this.fill * (thrScale < 1 ? thrScale : 1);
      const fillEff = fillBase + (1 - fillBase) * blip;
      if (this.overrun) {
        if (thrEff > 0.06 || rpm < idle * 1.22) this.overrun = false;
      } else if (thrEff < 0.03 && rpm > idle * 1.4) {
        this.overrun = true;
        this.sinceLift = 0;
      }
      this.sinceLift += dt;
      const spoolTarget = turbo ? clamp01((this.map - ATMOSPHERE) / boostSpan) : 0;
      this.spool += (spoolTarget - this.spool) * this.kSpool;
      this.thrPeak = Math.max(thrEff, this.thrPeak - dt / 0.35);
      const dThr = (thrEff - this.thrPrev) * fs;
      this.thrPrev = thrEff;
      if (dThr > 2.5) this.tipIn = Math.min(1, this.tipIn + dThr * dt * 1.6);
      this.tipIn *= this.dTip;
      if (turbo && this.bovCooldown <= 0 && thrEff < 0.28 && this.thrPeak > 0.5 && this.spool > 0.12) {
        this.bovEnv = Math.min(1, this.spool * 1.2);
        this.bovSweep = 1;
        this.bovCooldown = 0.45;
      }
      this.bovCooldown -= dt;

      // --- crank and firing pulses --------------------------------------------
      const cps = (rpm * pitch) / 120;
      this.phase += cps * dt;
      if (this.phase >= 1) this.phase -= Math.floor(this.phase);
      const firing = !this.overrun && this.cut < 0.5;
      // High-rpm tuning comes in with rpm and load (fill falls within tens of ms on a lift, so it fades with it).
      let howlAmt = 0;
      if (howl) {
        const target = smoothstep(howl.fromRev, 1, rev) * smoothstep(0.25, 0.9, fillEff);
        howlAmt = this.howlAmt += (target - this.howlAmt) * this.kHowl;
      }
      const tonal = howl ? 1 - howl.noiseCut * howlAmt : 1;
      if (flap) {
        // Opens on the driver's demand or manifold load, whatever the rpm; hysteresis stops it chattering.
        const load = Math.max(fillEff, thrEff);
        if (this.flapOpen ? load < flap.openLoad - 0.15 : load > flap.openLoad) this.flapOpen = !this.flapOpen;
        this.flapPos += ((this.flapOpen ? 1 : 0) - this.flapPos) * this.kFlap;
      }
      // Pumping pulses on overrun; combustion pulses scale with cylinder fill.
      // Game mix: low load and overrun keep presence (about −13 LU at idle rather than a real car's −20),
      // and a gentle rpm compensation stops idle and low-rpm coasting from vanishing.
      const rpmGain = Math.max(rev, 0.08) ** -0.15;
      const combust = (firing ? (0.23 + 0.77 * fillEff ** 1.5) * cm * (1 + 0.12 * rough) : 0.3 + 0.08 * (this.map / ATMOSPHERE)) * rpmGain;
      const cov = lerp(v.cov.idle, v.cov.load, clamp01(fillEff * 1.4)) * (1 + 1.5 * rough);
      // Pulse decay scales with crank angle (shorter at load and when rough); the front is set by gas dynamics.
      const secPerDeg = cps > 0 ? 1 / (cps * 720) : 1;
      const decayDeg = firing ? lerp(v.pulse.idleDeg, v.pulse.loadDeg, fillEff) * (1 - 0.15 * rough) : v.pulse.overrunDeg;
      const decayS = Math.min(DECAY_MAX_S, Math.max(DECAY_MIN_S, decayDeg * secPerDeg));
      const attackS = firing ? lerp(ATTACK_IDLE_S, ATTACK_LOAD_S * (v.pulse.loadDeg / 24), fillEff) * (1 - 0.25 * rough) : ATTACK_OVERRUN_S;
      const intakeAmp = thrEff ** 0.7 * (0.3 + 0.7 * rev) * (turbo ? 0.4 : 1) * (1 + 0.6 * this.tipIn);
      let b0 = 0;
      let b1 = 0;
      let intake = 0;
      for (let k = 0; k < this.n; k++) {
        let u = this.phase - this.slotPhase[k] - EVO - this.slotDelay[k] * cps;
        u -= Math.floor(u);
        if (u < this.prevU[k] && rpm > 1) {
          // Exhaust valve opens: a new blowdown pulse.
          let a = combust * this.slotWeight[k] * (1 + cov * noise.gauss());
          let att = attackS;
          if (this.blatPending > 0 && firing) {
            // Re-lit cylinders after the ignition cut: a fat, raspy blat.
            this.blatPending--;
            a *= 1.6 + 1.4 * g.blat;
            att *= 0.6;
            this.crackBank[this.slotBank[k]] = Math.max(this.crackBank[this.slotBank[k]], 0.55 * g.blat);
          } else if (v.pops > 0 && !firing && rpm > 2100) {
            const chance = v.pops * (this.cut > 0.5 ? 0.12 : 0.07 * Math.exp(-this.sinceLift / 1.4));
            if (noise.unit() < chance) {
              a = (0.9 + 1.6 * noise.unit()) * v.pops;
              att = ATTACK_LOAD_S * 0.5;
              this.crackBank[this.slotBank[k]] = Math.max(this.crackBank[this.slotBank[k]], (0.5 + 0.5 * noise.unit()) * v.pops);
            }
          }
          this.amp[k] = Math.max(0, a);
          this.decayState[k] = 1;
          this.attackState[k] = 1;
          this.decayK[k] = Math.exp(-dt / decayS);
          this.attackK[k] = Math.exp(-dt / att);
          if (firing) {
            this.tickEnv = 1;
            this.injEnv = 1;
          }
        }
        this.prevU[k] = u;
        const d = this.decayState[k];
        if (d > 1e-4) {
          const pv = this.amp[k] * (1 - this.attackState[k]) * d;
          this.decayState[k] = d * this.decayK[k];
          this.attackState[k] *= this.attackK[k];
          if (this.slotBank[k] === 0) b0 += pv;
          else b1 += pv;
        }
        let w = this.phase - this.slotPhase[k] - IVO;
        w -= Math.floor(w);
        if (w < this.prevW[k] && intakeAmp > 1e-4) {
          this.intakeDecay[k] = 1;
          this.intakeAttack[k] = 1;
          this.intakeAmp[k] = intakeAmp;
        }
        this.prevW[k] = w;
        const id = this.intakeDecay[k];
        if (id > 1e-4) {
          intake -= this.intakeAmp[k] * (1 - this.intakeAttack[k]) * id;
          this.intakeDecay[k] = id * this.kIntakeDecay;
          this.intakeAttack[k] *= this.kIntakeAttack;
        }
      }

      // --- exhaust ------------------------------------------------------------
      const flow = (0.35 + 0.65 * fillEff) * (0.45 + 0.8 * rev) * (1 + rough);
      let x0 = b0 + v.rasp * flow * this.raspHp[0].process(noise.next()) * Math.abs(b0) * 2.6 * tonal;
      let x1 = b1 + v.rasp * flow * this.raspHp[1].process(noise.next()) * Math.abs(b1) * 2.6 * tonal;
      if (this.crackBank[0] > 1e-4) {
        x0 += this.crackBank[0] * this.crackHp[0].process(noise.next()) * 1.4;
        this.crackBank[0] *= this.dCrack;
      }
      if (this.crackBank[1] > 1e-4) {
        x1 += this.crackBank[1] * this.crackHp[1].process(noise.next()) * 1.4;
        this.crackBank[1] *= this.dCrack;
      }
      if (v.turbine > 0) {
        const keep = 1 - 0.35 * v.turbine;
        x0 = this.turbineLp[0].process(x0) * keep;
        x1 = this.turbineLp[1].process(x1) * keep;
      }
      x0 = this.systemComb[0].process(this.headerComb[0].process(x0));
      x1 = this.systemComb[1].process(this.headerComb[1].process(x1));
      let l: number;
      let r: number;
      if (v.dualExhaust) {
        l = x0 + v.crossFeed * x1;
        r = x1 + v.crossFeed * x0;
      } else {
        l = x0 + x1;
        r = this.tipDelay.process(l);
      }
      l = this.mufflerL.process(l);
      r = this.mufflerR.process(r);
      for (let f = 0; f < this.formantsL.length; f++) {
        l = this.formantsL[f].process(l);
        r = this.formantsR[f].process(r);
      }
      if (this.howlL) {
        const g = howlPeak * howlAmt;
        l += g * this.howlL.process(l);
        r += g * this.howlR!.process(r);
      }
      if (this.flapL) {
        const g = flapPeak * this.flapPos;
        const open = 1 + flapBroad * this.flapPos;
        l = (l + g * this.flapL.process(l)) * open;
        r = (r + g * this.flapR!.process(r)) * open;
      }
      l = this.tailL.process(l);
      r = this.tailR.process(r);

      // --- induction ----------------------------------------------------------
      const airflow = thrEff * (0.25 + 0.75 * rev);
      let ind = this.airbox.process(intake) * 1.8 * (howl ? 1 + howl.intake * howlAmt : 1);
      ind += this.roar.process(noise.next()) * airflow * (0.35 + 2.2 * Math.abs(intake)) * (turbo ? 0.25 : 0.7) * tonal;
      ind *= v.intake.level;

      // --- mechanical ---------------------------------------------------------
      // Block radiation: noise excited by each combustion (not the exhaust pulse itself, so it cannot comb against it).
      let mech = this.block.process(noise.next() * (b0 + b1)) * v.mech.level * 0.7 * (0.35 + 0.65 * fillEff) * tonal;
      if (this.tickEnv > 1e-4) {
        mech += this.tickHp.process(noise.next()) * this.tickEnv * v.mech.tick * 0.06 * (0.4 + 0.6 * rev);
        this.tickEnv *= this.dTick;
      }
      if (v.mech.injector > 0) {
        const di = this.injEnv > 1e-4 ? this.injEnv * (noise.next() + 0.6) : 0;
        this.injEnv *= this.dInj;
        mech += this.injector.process(di) * v.mech.injector * 0.16 * (1 - fillEff) ** 2 * clamp01(1.6 - rpm / 2500);
      }

      // --- forced induction ---------------------------------------------------
      let forced = 0;
      if (turbo) {
        const sp = this.spool;
        if (sp > 1e-3) {
          const jitter = this.whistleJitter.process(noise.next());
          const wHz = lerp(turbo.whistleHz[0], turbo.whistleHz[1], sp) * (1 + 0.004 * jitter);
          this.whistlePhase += wHz * dt;
          if (this.whistlePhase >= 1) this.whistlePhase -= 1;
          forced += Math.sin(2 * Math.PI * this.whistlePhase) * turbo.whistle * 0.03 * sp ** 1.6 * (0.3 + 0.7 * thrEff);
          forced += this.whoosh.process(noise.next()) * turbo.whoosh * 0.11 * sp * (0.3 + 0.7 * rev) * (0.35 + 0.65 * thrEff);
        }
        if (this.bovEnv > 1e-4) {
          this.flutterPhase += 19 * dt;
          const flutter = 1 - turbo.flutter * (0.5 + 0.5 * Math.sin(2 * Math.PI * this.flutterPhase));
          forced += this.bovBand.process(noise.next()) * this.bovEnv * turbo.bov * 0.3 * flutter;
          this.bovEnv *= this.dBov;
          this.bovSweep *= this.dSweep;
        }
      }
      if (sc) {
        this.scPhase += ((rpm / 60) * sc.order) * dt;
        if (this.scPhase >= 1) this.scPhase -= Math.floor(this.scPhase);
        const s = Math.sin(2 * Math.PI * this.scPhase);
        forced += (s + 0.35 * Math.sin(4 * Math.PI * this.scPhase)) * sc.level * 0.035 * (0.25 + 0.75 * fillEff) * rev ** 1.2;
      }

      // --- gearbox engagement ---------------------------------------------------
      let clunk = 0;
      if (this.clunkEnv > 1e-4) {
        this.clunkPhase += (this.clunkSoft ? 52 : 72) * dt;
        clunk = Math.sin(2 * Math.PI * this.clunkPhase) * this.clunkEnv * (this.clunkSoft ? 0.06 : 0.045);
        this.clunkEnv *= this.clunkSoft ? this.dClunkSoft : this.dClunk;
      }
      if (this.clickEnv > 1e-4) {
        clunk += this.clickHp.process(noise.next()) * this.clickEnv * 0.022;
        this.clickEnv *= this.dClick;
      }

      const centre = ind + mech + forced + clunk;
      const out = v.level;
      left[offset + i] = this.dcL.process(l + centre) * out;
      right[offset + i] = this.dcR.process(r + centre) * out;
    }
  }

  /**
   * Driveline take-up. Crisp: a click and a short 72 Hz knock (dual-clutch, automated manual).
   * Soft: a rounder, lower and longer thump without the click (torque converter, manual).
   */
  private triggerClunk(level: number, soft: boolean): void {
    this.clunkArmed = false;
    if (level <= 0) return;
    // A loaded driveline takes up its lash harder.
    const scaled = level * (0.3 + 0.7 * Math.max(this.fill, this.thr));
    this.clunkEnv = scaled;
    this.clickEnv = soft ? 0 : scaled;
    this.clunkSoft = soft;
    this.clunkPhase = 0;
  }

  /**
   * Downshift rev match and settle, shared by every stepped gearbox.
   *
   * The engine is blipped while the lower gear is selected (a short, textured burst: rougher combustion,
   * a touch of rpm overshoot), then settles as the lower gear takes up: the blip falls away, a brief
   * dip and a take-up thump, then steady pull in the new gear. "Round" (torque converter, manual heel
   * and toe, CVT) spreads the blip and the settle out and thumps softly; "quick" (dual-clutch,
   * automated manual) keeps both short and engages with a click. A kickdown is already at full load:
   * it keeps the texture, overshoot and settle without an extra blip.
   */
  private revMatch(p: number, kind: ShiftKind, handoff: EngineVoicing['gearbox']['handoff']): { cm: number; blip: number; rough: number; pitch: number } {
    const g = this.v.gearbox;
    const quick = handoff === 'dual-clutch' || handoff === 'multi-clutch' || handoff === 'single-clutch';
    const cvt = handoff === 'cvt';
    const shape = quick
      ? { centre: 0.34, half: 0.22, settle: 0.86, settleHalf: 0.06, depth: 0.4, texture: 0.5, overshoot: 0.03 }
      : { centre: 0.38, half: 0.32, settle: 0.84, settleHalf: 0.13, depth: 0.24, texture: 0.32, overshoot: 0.016 };
    const amount = kind === 'kickdown' ? 0 : (kind === 'down-coast' ? 0.72 : 0.6) * (cvt ? 0.4 : g.blip);
    const burst = bell(p, shape.centre, shape.half);
    const blip = amount * burst;
    // The settle: blip gone, a dip as the gear takes up, then a little extra pull as the driveline loads.
    const cm = 1 - shape.depth * bell(p, shape.settle, shape.settleHalf) * (cvt ? 0.4 : 1) + 0.06 * bell(p, shape.settle + 2 * shape.settleHalf, shape.settleHalf);
    const rough = shape.texture * (kind === 'kickdown' ? 0.8 : Math.min(1, amount * 2)) * bell(p, shape.centre, shape.half * 1.2);
    const pitch = 1 + shape.overshoot * (kind === 'kickdown' ? 0.5 : Math.min(1, amount * 2)) * bell(p, shape.centre + shape.half * 0.8, shape.half * 0.9);
    if (this.settleArmed && p >= shape.settle - shape.settleHalf * 0.5) {
      this.settleArmed = false;
      this.clunkArmed = false;
      if (!cvt) this.triggerClunk(quick ? Math.max(0.35, g.clunk) : 0.45, !quick);
      // A dual-clutch on a sporty exhaust lets one burble through on the blip.
      if (quick && g.blat > 0.55 && kind !== 'kickdown') this.blatPending = Math.max(this.blatPending, 1);
    }
    return { cm, blip, rough, pitch };
  }

}
