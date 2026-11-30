/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAYABLE } from '../../data/catalog';
import { loudnessTrimDb, TARGET_LUFS } from '../calibration';
import { measureCalibration } from '../calibrationRuns';
import { LOUDNESS_TRIM_DB } from '../calibration.generated';
import { voicingKey } from '../voicing';

const FILE = new URL('../calibration.generated.ts', import.meta.url);

/** Every voice the app can play: each playable car, plus the Ioniq 5 N's simulated engine (N e-Shift). */
const VOICES = PLAYABLE.flatMap((spec) => [
  { spec, virtual: false },
  ...(spec.electric?.virtualShift ? [{ spec, virtual: true }] : []),
]);

/**
 * Loudness trims are generated offline (`npm run generate:audio`). This test
 * re-measures every voice at the reference load and fails if the committed
 * table is stale, so the level match cannot drift as voicings change.
 */
describe('loudness calibration', { timeout: 120_000 }, () => {
  const fresh: Record<string, number> = {};
  const parts: Record<string, ReturnType<typeof measureCalibration>> = {};
  for (const { spec, virtual } of VOICES) {
    const key = voicingKey(spec, virtual);
    parts[key] = measureCalibration(spec, virtual);
    fresh[key] = Math.round((TARGET_LUFS - parts[key].reference) * 100) / 100;
  }

  if (process.env.UPDATE_GENERATED) {
    it('writes the generated table', () => {
      const head = readFileSync(FILE, 'utf8').split('export const')[0];
      writeFileSync(FILE, `${head}export const LOUDNESS_TRIM_DB: Readonly<Record<string, number>> = ${JSON.stringify(fresh, null, 2)};\n`);
      expect(Object.keys(fresh).length).toBe(VOICES.length);
    });
    return;
  }

  it('covers every voice', () => {
    expect(Object.keys(LOUDNESS_TRIM_DB).sort()).toEqual(Object.keys(fresh).sort());
    expect(VOICES.length).toBe(86);
  });

  it.each(Object.keys(fresh))('%s is up to date (within 0.1 dB)', (key) => {
    expect(Math.abs(LOUDNESS_TRIM_DB[key] - fresh[key])).toBeLessThanOrEqual(0.1);
  });

  it('puts every voice within ±0.25 LU of the target at the reference, using the trim the app applies', () => {
    for (const { spec, virtual } of VOICES) {
      const key = voicingKey(spec, virtual);
      expect(Math.abs(parts[key].reference + loudnessTrimDb(spec, virtual) - TARGET_LUFS), key).toBeLessThanOrEqual(0.25);
    }
  });

  it('keeps both parts of the reference, the sweep and the active-driving run, within −20 ±2 LUFS for every voice', () => {
    for (const { spec, virtual } of VOICES) {
      const key = voicingKey(spec, virtual);
      const trim = loudnessTrimDb(spec, virtual);
      expect(Math.abs(parts[key].sweep + trim - TARGET_LUFS), `${key} sweep`).toBeLessThanOrEqual(2);
      if (parts[key].active !== null) expect(Math.abs(parts[key].active! + trim - TARGET_LUFS), `${key} active`).toBeLessThanOrEqual(2);
    }
  });
});
