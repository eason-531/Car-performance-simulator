import { describe, expect, it } from 'vitest';
import type { VehicleSpec } from '../../data/types';
import { FIXED_DT } from '../../physics/constants';
import { VEHICLES, lexus, sim, skoda } from '../../test-helpers';
import { SIM_DEFAULT_POLICY, STANDSTILL_GAP_M, type GapPolicy } from '../accGap';
import { AUTO_DRIVE_DEFAULTS } from '../autoDrive';
import { LiveDriveLoop } from '../liveDrive';
import type { TrafficMode } from '../road';

const nevera = VEHICLES.find((v) => v.id === '2022-rimac-nevera-eu-coupe-awd-ev')!;

/**
 * Fingerprint of an Auto Drive run: FNV-1a over the exact bits of speed,
 * distance and both pedal requests every 50 ms. The expected values were
 * recorded on main at 3ec9006 (before the following-gap setting existed); the
 * Lexus and Škoda values were re-recorded (Node 22.23.5) when the automatic
 * gained the drive modes, Normal (the default) running economy gears at part
 * throttle. The electric Nevera has no gears and keeps its value from main.
 */
function fingerprint(spec: VehicleSpec, mode: TrafficMode, seed: number, seconds: number, gap?: GapPolicy) {
  const loop = new LiveDriveLoop(sim(spec), 'auto', { trafficMode: mode, seed, gap });
  loop.engage();
  const buf = new Float64Array(4);
  let h = 0xcbf29ce484222325n;
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) {
    loop.step({ throttle: 0, brake: 0 });
    if (i % 50 === 0) {
      const c = loop.autoDriveView();
      buf[0] = loop.sim.state.speed;
      buf[1] = loop.sim.state.distance;
      buf[2] = c.throttle;
      buf[3] = c.brake;
      for (const b of new Uint8Array(buf.buffer)) {
        h ^= BigInt(b);
        h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
      }
    }
  }
  return h.toString(16);
}

describe('ACC following gap: the untouched default', () => {
  it('the simulator default is the original 2-second gap with the original standstill gap', () => {
    expect(SIM_DEFAULT_POLICY).toEqual({ kind: 'time', timeGapS: AUTO_DRIVE_DEFAULTS.timeGapS });
    expect(STANDSTILL_GAP_M).toBe(AUTO_DRIVE_DEFAULTS.standstillGapM);
  });

  it.each([
    ['Lexus, Cut-in test', lexus, 'cut-in', 1, '109fed3278461f03'],
    ['Škoda, Stuck seed 3', skoda, 'stuck', 3, '847e6acf62489075'],
    ['Nevera, Mid seed 7', nevera, 'mid', 7, '22e9bec2ffc83a2e'],
  ] as [string, VehicleSpec, TrafficMode, number, string][])('follows bit-for-bit with the gap setting untouched (%s)', (_, spec, mode, seed, expected) => {
    // No gap given (an untouched save) and the default policy given explicitly both reproduce main exactly.
    expect(fingerprint(spec, mode, seed, 60)).toBe(expected);
    expect(fingerprint(spec, mode, seed, 60, SIM_DEFAULT_POLICY)).toBe(expected);
  }, 120_000);
});
