import { canonicalId, findEntry } from '../data/catalog';
import { SIM_DEFAULT_POLICY, STANDSTILL_GAP_M, type DefaultGap, type GapPolicy } from './accGap';

/**
 * Factory adaptive cruise control defaults, per exact catalog configuration.
 *
 * A car's "Default" following gap is its documented factory default only when
 * the manufacturer's documentation for that exact configuration states it
 * (setting selected at start-up and what that setting means). Everything
 * else keeps the simulator's own default (2.0 s + 5 m at a stop):
 *  - `none`: the configuration has no factory ACC (from the catalog's owner
 *    data or a cited source);
 *  - unknown (no record): fitment or the default could not be verified.
 * Factory ACC data never gates Auto Drive: every playable car has the
 * simulator's ACC, with any gap.
 */
export interface FactoryAccSource {
  title: string;
  publisher: string;
  url: string;
}

export type FactoryAccRecord =
  | {
      status: 'documented';
      /** The documented start-up setting, e.g. "Long (3 of 3)". */
      setting: string;
      /** The documented setting as a simulator policy (time gap fitted to the stated distance and speed). */
      policy: GapPolicy;
      /** How the documented figure maps to the policy. */
      note: string;
      source: FactoryAccSource;
    }
  | { status: 'none'; note: string; source?: FactoryAccSource };

/**
 * Time gap equivalent to a documented distance at a documented speed under
 * the simulator's time-gap law (standstill gap + T · v), rounded to 0.1 s.
 */
export function timeGapFromDistance(distanceM: number, speedKmh: number): number {
  return Math.round(((distanceM - STANDSTILL_GAP_M) / (speedKmh / 3.6)) * 10) / 10;
}

/** Verified records, keyed by catalog id. Add a car only with a source for its exact configuration. */
export const FACTORY_ACC: Readonly<Record<string, FactoryAccRecord>> = {};

export type FactoryAccStatus = 'documented' | 'none' | 'unknown';

export function factoryAcc(id: string): { status: FactoryAccStatus; record: FactoryAccRecord | null } {
  const cid = canonicalId(id);
  const record = FACTORY_ACC[cid] ?? null;
  if (record) return { status: record.status, record };
  // The owner's own equipment record (e.g. the Superb: "No adaptive cruise control on this car").
  const owner = findEntry(cid)?.owner;
  if (owner?.acc === false) return { status: 'none', record: { status: 'none', note: owner.note } };
  return { status: 'unknown', record: null };
}

/** What Default means for a car. */
export function defaultGapFor(id: string): DefaultGap {
  const f = factoryAcc(id);
  if (f.record?.status === 'documented') {
    return { source: 'factory', policy: f.record.policy, label: `Factory default · ${f.record.setting}`, reason: `${f.record.note} Source: ${f.record.source.publisher}, ${f.record.source.title}.` };
  }
  if (f.status === 'none') {
    return { source: 'simulator', policy: SIM_DEFAULT_POLICY, label: 'Simulator default', reason: 'This car has no factory adaptive cruise control, so Default uses the simulator’s 2.0 s gap (5 m at a stop).' };
  }
  return { source: 'simulator', policy: SIM_DEFAULT_POLICY, label: 'Simulator default', reason: 'This car’s factory ACC default could not be verified, so Default uses the simulator’s 2.0 s gap (5 m at a stop).' };
}
