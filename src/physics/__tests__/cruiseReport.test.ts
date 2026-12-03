import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { LiveDriveLoop } from '../../assist/liveDrive';
import { PLAYABLE } from '../../data/catalog';
import { sim } from '../../test-helpers';
import { FIXED_DT } from '../constants';
import { kmhToMs } from '../units';

/**
 * Cruise gear report (opt-in: CRUISE_REPORT=<file.json>): every car with gears accelerates (pedal 0.6) to 50,
 * 80 and 110 km/h, the game's cruise control holds the speed, and after 15 s of settling the gear, engine
 * speed and cruise pedal are recorded with any gear change in the next 15 s — in Normal and Sport. Run on an
 * older tree, the drive mode is ignored and both columns show that tree's single schedule.
 */
it.skipIf(!process.env.CRUISE_REPORT)('writes the cruise gear report', () => {
  const rows: Record<string, unknown>[] = [];
  for (const spec of PLAYABLE) {
    const v = sim(spec);
    const twoSpeed = !!v.electric?.motors.some((m) => m.reductions.length > 1);
    if (v.transmission.cvt || (v.electric && !twoSpeed)) continue;
    for (const mode of ['normal', 'sport']) {
      for (const kmh of [50, 80, 110]) {
        const loop = new LiveDriveLoop(sim(spec), 'auto');
        (loop.sim as unknown as { driveMode: string }).driveMode = mode;
        const s = loop.sim;
        for (let i = 0; i < 60 / FIXED_DT && s.state.speed < kmhToMs(kmh); i++) loop.step({ throttle: 0.6, brake: 0 });
        loop.cruiseSet();
        for (let i = 0; i < 15 / FIXED_DT; i++) loop.step({ throttle: 0, brake: 0 });
        const gear = s.state.gear;
        const rpm = s.state.engineRpm;
        const pedal = loop.applied.throttle;
        let changes = 0;
        let g = gear;
        for (let i = 0; i < 15 / FIXED_DT; i++) {
          loop.step({ throttle: 0, brake: 0 });
          if (s.state.gear !== g) {
            changes++;
            g = s.state.gear;
          }
        }
        rows.push({ id: spec.id, name: spec.shortName, transmission: v.transmission.type, gears: s.gearCount, mode, kmh, gear, rpm: Math.round(rpm), pedal: +pedal.toFixed(3), changes });
      }
    }
  }
  writeFileSync(process.env.CRUISE_REPORT!, JSON.stringify(rows, null, 1));
}, 900_000);
