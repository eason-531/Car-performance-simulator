import { launchThrottle, sampleAt, type LaunchTechnique, type TraceSample } from '../physics/runners';
import type { SoundFrame } from './frames';

/** Playback after the last car crosses the line, s, and the sound's fade-out at its end, s. */
export const DRAG_PLAYBACK_TAIL_S = 2.2;
export const DRAG_END_FADE_S = 1;
/** Depth of the end fade, dB. */
const END_FADE_DB = -36;

/**
 * Drag Race sound frames at a playback time. The listener is the chase camera, which follows the leader and
 * stops at the finish line. Past the line a car lifts and brakes gently (its pedals come with the run-out
 * trace), so its engine falls away while tyre roar and brake hiss remain, and it fades with distance as it runs
 * down the shut-down area. Every car fades out over the last `DRAG_END_FADE_S` of the playback.
 */
export function dragSoundFrames(
  traces: readonly (readonly TraceSample[])[],
  distanceM: number,
  raceTime: number,
  durationS: number,
  launch: LaunchTechnique,
): SoundFrame[] {
  const pos = traces.map((t) => sampleAt(t, raceTime));
  const listenerM = Math.min(distanceM, Math.max(...pos.map((p) => p.distanceM)));
  const fadeStart = durationS - DRAG_END_FADE_S;
  const fadeDb = raceTime > fadeStart ? Math.max(END_FADE_DB, (END_FADE_DB * (raceTime - fadeStart)) / DRAG_END_FADE_S) : 0;
  return pos.map((p) => ({
    rpm: p.rpm,
    gear: p.gear,
    boostBar: p.boostBar,
    ...(p.powerKw !== undefined ? { powerKw: p.powerKw } : {}),
    throttle: p.throttle ?? launchThrottle(launch, raceTime),
    brake: p.brake ?? 0,
    speedKmh: p.speedKmh,
    distanceM: p.distanceM - listenerM,
    fadeDb,
  }));
}
