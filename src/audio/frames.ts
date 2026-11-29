import { IDLE_CONTROLS, type Controls } from './dsp/types';
import type { SoundProfile } from './profile';

const ATMOSPHERE_BAR = 1.013;

/** What a view hands the sound engine each frame. */
export interface SoundFrame {
  rpm: number;
  throttle: number;
  /** Boost gauge, bar (manifold pressure − atmosphere). */
  boostBar: number;
  gear: number;
  /** Live runs: the simulator's shift in progress (sim seconds), or null. Playback omits it and shifts are inferred from gear changes. */
  shift?: { from: number; to: number; elapsedS: number; durationS: number } | null;
  fuelCut?: boolean;
  powerKw?: number;
}

/**
 * Turns frames into synthesizer controls. Live frames carry the simulator's
 * shift; playback frames (Tests, Drag) only carry the gear, so a gear change
 * starts a shift of the gearbox's published duration. `timeScale` is how much
 * faster than real time the frames advance (Tests play back at 4×).
 */
export class FrameMapper {
  private lastGear = 0;
  private inferred: { from: number; to: number; startS: number; durationS: number } | null = null;

  constructor(private readonly profile: SoundProfile, private readonly timeScale = 1) {}

  controls(frame: SoundFrame, nowS: number): Controls {
    const p = this.profile;
    const scale = Math.max(0.1, this.timeScale);
    const c: Controls = {
      ...IDLE_CONTROLS,
      rpm: Number.isFinite(frame.rpm) ? Math.max(0, frame.rpm) : 0,
      throttle: Number.isFinite(frame.throttle) ? Math.min(1, Math.max(0, frame.throttle)) : 0,
      map: Number.isFinite(frame.boostBar) ? Math.max(0.2, frame.boostBar + ATMOSPHERE_BAR) : 0.3,
      fuelCut: frame.fuelCut ? 1 : 0,
      power: p.motorPowerKw > 0 ? Math.min(1, Math.max(0, (frame.powerKw ?? 0) / p.motorPowerKw)) : 0,
    };
    const stepped = p.transmission !== 'cvt' && p.transmission !== 'direct-drive';
    if (frame.shift !== undefined) {
      const s = frame.shift;
      if (s && stepped && s.from !== s.to) {
        c.shift = Math.min(1, Math.max(0, s.elapsedS / Math.max(1e-3, s.durationS)));
        c.shiftFrom = s.from;
        c.shiftTo = s.to;
        c.shiftDuration = s.durationS / scale;
      }
    } else if (stepped) {
      if (this.lastGear !== 0 && frame.gear !== this.lastGear) {
        const up = frame.gear > this.lastGear;
        const steps = Math.abs(frame.gear - this.lastGear);
        const base = up ? p.upshiftS : p.downshiftS;
        this.inferred = { from: this.lastGear, to: frame.gear, startS: nowS, durationS: (base * (1 + 0.15 * (steps - 1))) / scale };
      }
      const s = this.inferred;
      if (s) {
        const progress = (nowS - s.startS) / s.durationS;
        if (progress >= 1) this.inferred = null;
        else {
          c.shift = Math.max(0, progress);
          c.shiftFrom = s.from;
          c.shiftTo = s.to;
          c.shiftDuration = s.durationS;
        }
      }
    }
    this.lastGear = frame.gear;
    return c;
  }
}
