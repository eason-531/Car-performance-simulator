import { bell, Biquad, clamp01, OnePole, smoothingCoeff, smoothstep } from './filters';
import { Noise } from './rng';
import type { Controls, MotorVoicing, Synth } from './types';
import { IDLE_CONTROLS } from './types';

/**
 * Electric drive unit voice: electromagnetic order whine per motor (slightly
 * detuned between motors so multi-motor cars shimmer), reduction-gear mesh
 * whine that follows torque, the inverter carrier with motor-speed sidebands,
 * and a low drivetrain hum. Silent at rest; a softer regeneration whine on lift.
 */
export class MotorSynth implements Synth {
  private readonly fs: number;
  private readonly v: MotorVoicing;
  private readonly noise: Noise;
  private target: Controls = { ...IDLE_CONTROLS };
  private primed = false;
  private time = 0;
  private shiftActive = false;
  private shiftFrom = 0;
  private shiftTo = 0;
  private shiftT0 = 0;
  private shiftDur = 0.25;
  private thumpArmed = false;
  private thumpEnv = 0;
  private thumpPhase = 0;
  private readonly dThump: number;
  private rpm = 0;
  private power = 0;
  private thr = 0;
  private readonly phases: Float64Array;
  private meshPhase = 0;
  private invPhase = 0;
  private sidePhase = 0;
  /** Rotor rotation (once per revolution): amplitude modulation gives each order its sidebands. */
  private rotorPhase = 0;
  private readonly magnetic: Biquad;
  private readonly humLp: OnePole;
  private readonly humBand: Biquad;
  private readonly kRpm: number;
  private readonly kPow: number;
  private readonly orderCount: number;

  constructor(voicing: MotorVoicing, sampleRate: number, seed = 1) {
    this.fs = sampleRate;
    this.v = voicing;
    this.noise = new Noise(seed);
    this.orderCount = voicing.motors.reduce((n, m) => n + m.orders.length, 0);
    this.phases = new Float64Array(this.orderCount);
    this.humLp = new OnePole(sampleRate, 260);
    this.humBand = new Biquad(sampleRate, 'bandpass', 720, 1.2);
    this.magnetic = new Biquad(sampleRate, 'bandpass', 1000, 5);
    this.kRpm = smoothingCoeff(sampleRate, 0.012);
    this.kPow = smoothingCoeff(sampleRate, 0.03);
    this.dThump = Math.exp(-1 / (0.06 * sampleRate));
  }

  setControls(c: Controls): void {
    this.target = c;
    if (!this.primed) {
      // Start at the current motor speed: no whine sweeping up from 0 when a voice is created.
      this.primed = true;
      this.rpm = Math.max(0, c.rpm);
      this.power = clamp01(c.power);
      this.thr = clamp01(c.throttle);
    }
    // Two-speed drive (Taycan rear axle): the controller pulls torque through the change, the gear takes up.
    if (c.shift >= 0 && c.shiftTo !== c.shiftFrom) {
      if (!this.shiftActive || c.shiftFrom !== this.shiftFrom || c.shiftTo !== this.shiftTo) {
        this.shiftActive = true;
        this.shiftFrom = c.shiftFrom;
        this.shiftTo = c.shiftTo;
        this.shiftDur = Math.max(0.02, c.shiftDuration);
        this.shiftT0 = this.time - clamp01(c.shift) * this.shiftDur;
        this.thumpArmed = true;
      }
    } else this.shiftActive = false;
  }

  render(left: Float32Array, right: Float32Array, offset: number, count: number): void {
    const v = this.v;
    const c = this.target;
    const dt = 1 / this.fs;
    const nyquistGuard = this.fs * 0.42;
    // Magnetic noise band riding on the main electromagnetic order (updated per block).
    const mainOrder = v.motors[0]?.orders[0] ?? 8;
    this.magnetic.set(Math.max(80, (this.rpm / 60) * mainOrder * 1.5), 5);
    for (let i = 0; i < count; i++) {
      this.time += dt;
      let shiftDip = 1;
      if (this.shiftActive) {
        const p = clamp01((this.time - this.shiftT0) / this.shiftDur);
        shiftDip = 1 - 0.6 * bell(p, 0.38, 0.32);
        if (this.thumpArmed && p >= 0.8) {
          this.thumpArmed = false;
          this.thumpEnv = 0.5 + 0.5 * this.power;
          this.thumpPhase = 0;
        }
      }
      this.rpm += (Math.max(0, c.rpm) - this.rpm) * this.kRpm;
      this.power += (clamp01(c.power) - this.power) * this.kPow;
      this.thr += (clamp01(c.throttle) - this.thr) * this.kPow;
      const rpm = this.rpm;
      const moving = smoothstep(30, 700, rpm);
      if (moving <= 0) {
        left[offset + i] = 0;
        right[offset + i] = 0;
        continue;
      }
      const rev = clamp01(rpm / v.maxRpm);
      const torque = clamp01(this.power / Math.max(0.18, rev));
      // Driving: whine grows with current; lifting: regeneration keeps a softer whine.
      const drive = 0.22 + 0.78 * Math.sqrt(this.power);
      const regen = this.thr < 0.03 ? 0.32 * smoothstep(0.05, 0.3, rev) : 0;
      const excite = Math.max(drive * (this.thr < 0.03 ? 0.35 : 1), regen) * moving * shiftDip;
      const n = this.noise.next();
      const rps = rpm / 60;
      this.rotorPhase += rps * dt;
      if (this.rotorPhase >= 1) this.rotorPhase -= Math.floor(this.rotorPhase);
      const rotor = 2 * Math.PI * this.rotorPhase;
      let l = 0;
      let r = 0;
      let o = 0;
      for (const m of v.motors) {
        let s = 0;
        for (let j = 0; j < m.orders.length; j++, o++) {
          const hz = rps * m.orders[j] * (1 + m.detune);
          this.phases[o] += hz * dt;
          if (this.phases[o] >= 1) this.phases[o] -= Math.floor(this.phases[o]);
          if (hz > nyquistGuard) continue;
          // Ear-friendly roll-off of very high orders.
          const roll = 1 / (1 + (hz / 6500) ** 2);
          // Rotor eccentricity and slotting modulate each order: sidebands at ± one rotor order.
          const am = 1 + 0.32 * Math.sin(rotor * (1 + j) + o);
          s += Math.sin(2 * Math.PI * this.phases[o]) * m.gains[j] * roll * am;
        }
        l += s * (0.5 - 0.35 * m.pan);
        r += s * (0.5 + 0.35 * m.pan);
      }
      // Low-speed presence: a full-power launch is carried by the motor orders and the inverter even while
      // the orders are still low in pitch (otherwise a launch sounds ~10 LU quieter than the same power at speed).
      const lowSpeed = Math.max(rev, 0.08) ** -0.45;
      const whine = excite * 0.05 * lowSpeed;
      l *= whine;
      r *= whine;

      // Gear mesh whine follows torque (drive or regeneration).
      const meshHz = rps * v.mesh.order;
      this.meshPhase += meshHz * dt;
      if (this.meshPhase >= 1) this.meshPhase -= Math.floor(this.meshPhase);
      const mesh = meshHz < nyquistGuard
        ? Math.sin(2 * Math.PI * this.meshPhase) * v.mesh.level * 0.03 * (0.2 + 0.8 * Math.max(torque, regen)) * moving * lowSpeed
        : 0;

      // Inverter carrier with sidebands at the electrical frequency.
      const fe = rps * v.inverter.polePairs;
      this.invPhase += v.inverter.hz * dt;
      this.sidePhase += fe * dt;
      if (this.invPhase >= 1) this.invPhase -= Math.floor(this.invPhase);
      if (this.sidePhase >= 1) this.sidePhase -= Math.floor(this.sidePhase);
      const inv = Math.sin(2 * Math.PI * this.invPhase) * (0.6 + 0.4 * Math.cos(2 * Math.PI * this.sidePhase))
        * v.inverter.level * 0.012 * (0.15 + 0.85 * torque) * (1 + 1.5 * torque * (1 - rev)) * moving;

      const hum = (this.humLp.process(n) * 2.2 + this.humBand.process(n) * 0.5) * v.hum * 0.05 * (0.3 + 0.7 * excite) * (0.3 + 0.7 * rev);

      const magnetic = this.magnetic.process(n) * 0.9 * excite * whine * 20 * v.motors.length ** 0.5;
      let thump = 0;
      if (this.thumpEnv > 1e-4) {
        this.thumpPhase += 48 * dt;
        thump = Math.sin(2 * Math.PI * this.thumpPhase) * this.thumpEnv * 0.03;
        this.thumpEnv *= this.dThump;
      }
      const centre = mesh + inv + hum + magnetic + thump;
      left[offset + i] = (l + centre) * v.level;
      right[offset + i] = (r + centre) * v.level;
    }
  }
}
