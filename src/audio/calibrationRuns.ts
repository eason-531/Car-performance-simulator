import type { VehicleSpec } from '../data/types';
import { launchThrottle, runAccelerationRun, sampleAt } from '../physics/runners';
import { buildSimVehicle } from '../tuning/buildSimVehicle';
import { CALIBRATION_RATE, measureReference } from './calibration';
import { FrameMapper, type SoundFrame } from './frames';
import { integratedLoudness } from './loudness';
import { soundProfile } from './profile';
import { createSynth, renderTimeline, seedFor } from './render';
import { voicingFor, voicingKey } from './voicing';

/**
 * The active-driving reference used to level-match every voice (generator, tests and the review harness;
 * the app only reads the generated trims):
 *
 *   reference = mean of
 *     (a) the full-throttle sweep (calibration.ts `referenceTimeline`), and
 *     (b) a standing-start, full-throttle run through the gears, played back at 1× for ACTIVE_S
 *         (the Tests and Drag Race playback path: brake-boost launch, automatic shifts),
 *   each as ITU-R BS.1770 integrated loudness of the voice before the master limiter.
 *
 * (a) holds every car at comparable load; (b) adds the launch, the shifts and the time each car spends at
 * each rpm, so slow-revving or slow-spooling cars are not quieter in real use. The Ioniq 5 N's simulated
 * engine has no run of its own (runs never enable N e-Shift) and uses (a).
 */
export const ACTIVE_S = 7;

/** Frames of the standing-start active-driving run, 60 per second. */
export function activeDriveFrames(spec: VehicleSpec, seconds = ACTIVE_S): { t: number; frame: SoundFrame }[] {
  const run = runAccelerationRun(buildSimVehicle(spec), { launch: 'brake-boost', targetSpeedKmh: 400, targetDistanceM: 5000, maxTimeS: seconds + 0.5, sampleIntervalS: 1 / 60 });
  const frames: { t: number; frame: SoundFrame }[] = [];
  for (let t = 0; t <= Math.min(seconds, run.durationS) + 1e-9; t += 1 / 60) {
    const p = sampleAt(run.trace, t);
    frames.push({ t, frame: { rpm: p.rpm, throttle: launchThrottle('brake-boost', t), boostBar: p.boostBar, gear: p.gear, powerKw: p.powerKw } });
  }
  return frames;
}

/** Active-driving run loudness of a voice without trim, LUFS. */
export function measureActiveDrive(spec: VehicleSpec, sampleRate = CALIBRATION_RATE): number {
  const mapper = new FrameMapper(soundProfile(spec));
  const timeline = activeDriveFrames(spec).map((f) => ({ t: f.t, controls: mapper.controls(f.frame, f.t) }));
  const synth = createSynth(voicingFor(spec), sampleRate, seedFor(voicingKey(spec)));
  return integratedLoudness(renderTimeline(synth, timeline, ACTIVE_S, sampleRate), sampleRate);
}

/** Both parts of the reference and their mean (untrimmed), LUFS. */
export function measureCalibration(spec: VehicleSpec, virtualShift = false): { sweep: number; active: number | null; reference: number } {
  const sweep = measureReference(voicingFor(spec, virtualShift), voicingKey(spec, virtualShift));
  if (virtualShift) return { sweep, active: null, reference: sweep };
  const active = measureActiveDrive(spec);
  return { sweep, active, reference: (sweep + active) / 2 };
}
