import { describe, expect, it } from 'vitest';
import { runDragRace } from '../../physics/runners';
import { lexus, sim, skoda } from '../../test-helpers';
import { findVehicle } from '../../data/vehicles';
import { DRAG_END_FADE_S, DRAG_PLAYBACK_TAIL_S, dragSoundFrames } from '../dragSound';
import { SPATIAL_FLOOR_DB, SPATIAL_FAR_CUTOFF_HZ, SPATIAL_NEAR_CUTOFF_HZ, SPATIAL_REF_M, airCutoffHz, brakeHissLevel, distanceGainDb, tyreRoarLevel } from '../spatial';

describe('distance and road cues', () => {
  it('full level near the camera, −6 dB per doubling beyond, down to a floor', () => {
    expect(distanceGainDb(0)).toBe(0);
    expect(distanceGainDb(-SPATIAL_REF_M)).toBe(0);
    expect(distanceGainDb(SPATIAL_REF_M * 2)).toBeCloseTo(-6.02, 2);
    expect(distanceGainDb(SPATIAL_REF_M * 4)).toBeCloseTo(-12.04, 2);
    expect(distanceGainDb(1e6)).toBe(SPATIAL_FLOOR_DB);
    expect(distanceGainDb(Number.NaN)).toBe(0);
  });

  it('a distant car is duller (air absorption)', () => {
    expect(airCutoffHz(5)).toBe(SPATIAL_NEAR_CUTOFF_HZ);
    expect(airCutoffHz(100)).toBeLessThan(SPATIAL_NEAR_CUTOFF_HZ);
    expect(airCutoffHz(300)).toBeLessThan(airCutoffHz(100));
    expect(airCutoffHz(5000)).toBeCloseTo(SPATIAL_FAR_CUTOFF_HZ, 6);
  });

  it('tyre roar grows with speed; brake hiss needs the brake and speed', () => {
    expect(tyreRoarLevel(0)).toBe(0);
    expect(20 * Math.log10(tyreRoarLevel(200) / tyreRoarLevel(100))).toBeCloseTo(12.04, 1);
    // Below a full-throttle engine at any drag-strip speed.
    expect(tyreRoarLevel(350)).toBeLessThan(1);
    expect(brakeHissLevel(150, 0)).toBe(0);
    expect(brakeHissLevel(0, 0.3)).toBe(0);
    expect(brakeHissLevel(150, 0.3)).toBeGreaterThan(brakeHissLevel(150, 0.1));
    expect(brakeHissLevel(150, 0.3)).toBeGreaterThan(brakeHissLevel(40, 0.3));
  });
});

describe('Drag Race sound frames', () => {
  const race = runDragRace(sim(lexus), sim(skoda), 402.336);
  const traces = race.lanes.map((l) => l.trace);
  const [lexusEt, skodaEt] = race.lanes.map((l) => l.elapsedS!);
  const duration = Math.max(lexusEt, skodaEt) + DRAG_PLAYBACK_TAIL_S;
  const at = (t: number) => dragSoundFrames(traces, race.distanceM, t, duration, 'brake-boost');

  it('on the throttle and close to the camera during the race', () => {
    const f = at(5);
    for (const lane of f) {
      expect(lane.throttle).toBe(1);
      expect(lane.brake).toBe(0);
      expect(lane.fadeDb).toBe(0);
    }
    // The camera follows the leader (the Škoda): it is at the listener, the Lexus behind it.
    expect(f[1].distanceM).toBeCloseTo(0, 9);
    expect(f[0].distanceM!).toBeLessThan(0);
  });

  it('a car past the line lifts, brakes gently and draws away from the camera at the line, while the other still races', () => {
    // The Škoda wins; between its finish and the Lexus's, the Škoda is in its run-out.
    const t = skodaEt + 1.0;
    expect(t).toBeLessThan(lexusEt);
    const [lex, sko] = at(t);
    expect(lex.throttle).toBe(1);
    expect(sko.throttle).toBe(0);
    expect(sko.brake!).toBeGreaterThan(0);
    expect(sko.distanceM!).toBeGreaterThan(30);
    // Further down the shut-down area later on: quieter.
    expect(distanceGainDb(at(lexusEt).at(1)!.distanceM!)).toBeLessThan(distanceGainDb(sko.distanceM!));
    // The engine is off load: rpm below the trap rpm.
    expect(sko.rpm).toBeLessThan(at(skodaEt)[1].rpm);
  });

  it('fades out over the end of the playback', () => {
    expect(at(duration - DRAG_END_FADE_S - 0.01)[0].fadeDb).toBe(0);
    expect(at(duration - DRAG_END_FADE_S / 2)[0].fadeDb).toBeCloseTo(-18, 6);
    expect(at(duration)[0].fadeDb).toBeCloseTo(-36, 6);
  });

  it('an electric car keeps its motor power in the frames', () => {
    const taycan = findVehicle('2020-porsche-taycan-turbo-s-us-sedan-awd-ev2')!;
    const r = runDragRace(sim(taycan), sim(skoda), 201.168);
    const f = dragSoundFrames(r.lanes.map((l) => l.trace), r.distanceM, 2, 10, 'brake-boost');
    expect(f[0].powerKw!).toBeGreaterThan(100);
    expect(f[1].powerKw).toBeUndefined();
  });
});
