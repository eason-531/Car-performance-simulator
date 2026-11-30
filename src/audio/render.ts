import { EngineSynth } from './dsp/engine';
import { MotorSynth } from './dsp/motor';
import { hashSeed } from './dsp/rng';
import { IDLE_CONTROLS, type Controls, type Synth, type Voicing } from './dsp/types';

/** Render quantum, matching the Web Audio block size. */
export const BLOCK = 128;

export function createSynth(voicing: Voicing, sampleRate: number, seed = 1): Synth {
  return voicing.kind === 'motor' ? new MotorSynth(voicing, sampleRate, seed) : new EngineSynth(voicing, sampleRate, seed);
}

export function seedFor(key: string): number {
  return hashSeed(key) || 1;
}

export interface TimedControls {
  t: number;
  controls: Controls;
}

/**
 * Offline render of a control timeline (frames sorted by time; each holds
 * until the next), block by block as the AudioWorklet would.
 */
export function renderTimeline(synth: Synth, frames: readonly TimedControls[], durationS: number, sampleRate: number): [Float32Array, Float32Array] {
  const total = Math.ceil((durationS * sampleRate) / BLOCK) * BLOCK;
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  let next = 0;
  let current: Controls = frames[0]?.controls ?? IDLE_CONTROLS;
  for (let offset = 0; offset < total; offset += BLOCK) {
    const t = offset / sampleRate;
    while (next < frames.length && frames[next].t <= t + 1e-9) current = frames[next++].controls;
    synth.setControls(current);
    synth.render(left, right, offset, BLOCK);
  }
  return [left, right];
}

/** Apply a gain in dB in place. */
export function applyGainDb(channels: readonly Float32Array[], db: number): void {
  const g = 10 ** (db / 20);
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= g;
}
