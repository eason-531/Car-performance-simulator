import type { VehicleSpec } from '../data/types';
import { IDLE_CONTROLS, type Controls, type Voicing } from './dsp/types';
import { LOUDNESS_TRIM_DB } from './calibration.generated';
import { integratedLoudness } from './loudness';
import { createSynth, renderTimeline, seedFor, type TimedControls } from './render';
import { voicingFor, voicingKey } from './voicing';

/**
 * Loudness matching.
 *
 * Every voice is trimmed so that its *active-driving reference* measures
 * TARGET_LUFS (ITU-R BS.1770 integrated loudness of the voice before the
 * master limiter). The reference is the mean of a 3 s full-throttle sweep from
 * 40 % to 92 % of the red line at full boost (electric: full power from 25 %
 * to 85 % of the top motor speed) and a 7 s standing-start, full-throttle run
 * through the gears (calibrationRuns.ts). Idle, part load and lift-off are
 * left where each car's model puts them relative to that, so the dynamics
 * survive.
 *
 * Trims are pre-computed (calibration.generated.ts, `npm run generate:audio`);
 * a car missing from the table is measured on first use (sweep only).
 */

/** Active-driving reference loudness of every voice, LUFS (the mix before the master limiter: −20 ±2 LU). */
export const TARGET_LUFS = -20;
/** Sample rate used to measure trims (the synthesizer is rate-independent to well under 0.5 LU). */
export const CALIBRATION_RATE = 48000;
const REFERENCE_S = 3;

/** Control frames of the reference-load sweep for a voicing. */
export function referenceTimeline(voicing: Voicing, durationS = REFERENCE_S): TimedControls[] {
  const frames: TimedControls[] = [];
  for (let t = 0; t <= durationS + 1e-9; t += 1 / 60) {
    const x = t / durationS;
    const c: Controls = { ...IDLE_CONTROLS, throttle: 1 };
    if (voicing.kind === 'motor') {
      c.rpm = voicing.maxRpm * (0.25 + 0.6 * x);
      c.power = 1;
      c.map = 1.013;
    } else {
      c.rpm = voicing.redlineRpm * (0.4 + 0.52 * x);
      c.map = voicing.maxMapBar;
    }
    frames.push({ t, controls: c });
  }
  return frames;
}

/** Reference-load loudness of a voicing without trim, LUFS. */
export function measureReference(voicing: Voicing, key: string, sampleRate = CALIBRATION_RATE): number {
  const synth = createSynth(voicing, sampleRate, seedFor(key));
  // Half a second of lead-in so the smoothers and pipes settle; measure the sweep only.
  const lead = 0.5;
  const frames = referenceTimeline(voicing);
  const timeline = [{ t: 0, controls: frames[0].controls }, ...frames.map((f) => ({ t: f.t + lead, controls: f.controls }))];
  const [l, r] = renderTimeline(synth, timeline, REFERENCE_S + lead, sampleRate);
  const skip = Math.round(lead * sampleRate);
  return integratedLoudness([l.subarray(skip), r.subarray(skip)], sampleRate);
}

const runtime = new Map<string, number>();

/** Gain (dB) that brings this car's voice to the shared loudness target. */
export function loudnessTrimDb(spec: VehicleSpec, virtualShift = false): number {
  const key = voicingKey(spec, virtualShift);
  const stored = LOUDNESS_TRIM_DB[key];
  if (stored !== undefined) return stored;
  let trim = runtime.get(key);
  if (trim === undefined) {
    const measured = measureReference(voicingFor(spec, virtualShift), key);
    trim = Number.isFinite(measured) ? TARGET_LUFS - measured : 0;
    runtime.set(key, trim);
  }
  return trim;
}
