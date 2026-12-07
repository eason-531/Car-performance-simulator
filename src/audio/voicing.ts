import type { TransmissionType, VehicleSpec } from '../data/types';
import type { EngineVoicing, FiringSlot, Handoff, MotorVoicing, Voicing } from './dsp/types';
import { soundProfile, type SoundProfile } from './profile';

/**
 * Per-car sound voicing.
 *
 * No licensed recordings exist for this roster (searched 2026-11-29: nothing
 * for the 8AR-FTS IS 200t or the 206 kW EA888 / DQ250 Superb, nor clean
 * steady-rpm loops for the other cars), so every car uses an engine-family
 * model: firing order and bank routing from the engine layout, exhaust and
 * induction character from the car's tuning intent, and gearbox handoff from
 * the transmission type. Published exhaust dimensions are not available for
 * any car, so pipe lengths and muffler corners are family estimates. The two
 * owner cars are voiced individually (see OWNER_VOICINGS).
 *
 * Three family voices are tuned against stock-car recordings measured for the
 * rev-range review (docs/audio-review/rev-range): the Lexus LFA and Lamborghini
 * Huracán Performante howl near the red line under load (`howl`, `imbalance`),
 * and the Audi TT RS's load-opened exhaust flap adds its resonance (`flap`).
 */

type Character = 'refined' | 'standard' | 'sport' | 'track' | 'muscle' | 'hyper';

interface CarNote {
  character: Character;
  pops?: number;
  blat?: number;
  blip?: number;
  intake?: number;
  /** Unequal-length boxer headers (rumble). */
  rumble?: boolean;
  /** Hot-V with a cross-bank manifold: each turbo sees even pulses, so no cross-plane burble. */
  crossBank?: boolean;
  /** Atmospheric blow-off valve instead of a quiet recirculating diverter. */
  bov?: number;
  flutter?: number;
  whistle?: number;
  whoosh?: number;
  /** Supercharger whine order and level. */
  sc?: readonly [order: number, level: number];
  /** Exhaust system length, m (long trucks/sedans lower the drone). */
  system?: number;
  /** High-rpm induction/collector tuning (see EngineVoicing.howl). */
  howl?: EngineVoicing['howl'];
  /** Load-opened exhaust flap (see EngineVoicing.flap). */
  flap?: EngineVoicing['flap'];
  /**
   * Cylinder-to-cylinder variation beyond the manufacturing spread (1 = pulse strength ±12 %, runner timing up to
   * 0.22 ms): every half order of the 720° cycle is heard, not only the firing orders, and a V engine's bank order
   * no longer cancels in a mono mix.
   */
  imbalance?: number;
}

/** Engine-family character per playable car (owner cars are voiced in full below). */
const NOTES: Record<string, CarNote> = {
  '2023-honda-civic-type-r-us-hatch-fwd-6mt': { character: 'sport', pops: 0.15, blip: 0.6 },
  '2024-acura-integra-type-s-us-liftback-fwd-6mt': { character: 'sport', pops: 0.2, blip: 0.6 },
  '2023-toyota-gr-corolla-circuit-edition-us-hatch-awd-6mt': { character: 'sport', pops: 0.3, blip: 0.6 },
  '2021-toyota-gr-yaris-circuit-pack-uk-hatch-awd-6mt': { character: 'sport', pops: 0.3, blip: 0.6 },
  '2022-volkswagen-golf-r-us-hatch-awd-7dct': { character: 'sport', pops: 0.35, blat: 0.8, blip: 0.75 },
  '2022-volkswagen-golf-gti-autobahn-us-hatch-fwd-7dct': { character: 'standard', pops: 0.1, blat: 0.6, blip: 0.6 },
  '2019-hyundai-veloster-n-performance-package-us-hatch-fwd-6mt': { character: 'sport', pops: 0.9, blip: 0.7 },
  '1997-acura-integra-type-r-us-liftback-fwd-5mt': { character: 'track', intake: 0.8, blip: 0.4 },
  '2018-honda-accord-touring-2-0t-us-sedan-fwd-10at': { character: 'refined' },
  '2020-toyota-camry-trd-v6-us-sedan-fwd-8at': { character: 'standard', blip: 0.2 },
  '2021-mazda-mazda3-2-5-turbo-premium-plus-us-hatch-awd-6at': { character: 'refined' },
  '2022-honda-civic-si-us-sedan-fwd-6mt': { character: 'standard', blip: 0.35 },
  '2022-honda-civic-sport-touring-1-5t-us-hatch-fwd-cvt': { character: 'refined' },
  '2023-toyota-prius-limited-awd-us-liftback-awd-ecvt': { character: 'refined', intake: 0.15 },
  '2025-hyundai-elantra-n-dct-us-sedan-fwd-8dct': { character: 'sport', pops: 0.9, blat: 0.8, blip: 0.8 },
  '2022-subaru-wrx-limited-us-sedan-awd-6mt': { character: 'standard', blip: 0.35 },
  '2019-subaru-wrx-sti-s209-us-sedan-awd-6mt': { character: 'sport', rumble: true, pops: 0.2, bov: 0.55, blip: 0.4 },
  '2015-mitsubishi-lancer-evolution-final-edition-us-sedan-awd-5mt': { character: 'sport', bov: 0.55, flutter: 0.2, pops: 0.2, blip: 0.4 },
  '2016-lexus-gs-350-f-sport-rwd-us-sedan-rwd-8at': { character: 'standard', intake: 0.45, blip: 0.3 },
  '2016-lexus-gs-f-us-sedan-rwd-8at': { character: 'sport', intake: 0.65, blip: 0.5, pops: 0.15 },
  '2022-lexus-is-500-f-sport-performance-premium-us-sedan-rwd-8at': { character: 'sport', intake: 0.6, blip: 0.5, pops: 0.2 },
  '2018-kia-stinger-gt2-3-3t-awd-us-liftback-awd-8at': { character: 'standard', pops: 0.1 },
  '2022-genesis-g70-3-3t-awd-us-sedan-awd-8at': { character: 'standard', pops: 0.1 },
  '2022-cadillac-ct4-v-blackwing-us-sedan-rwd-6mt': { character: 'sport', pops: 0.4, blip: 0.7 },
  '2022-cadillac-ct5-v-blackwing-10at-us-sedan-rwd-10at': { character: 'muscle', pops: 0.4, blip: 0.5, blat: 0.2, sc: [18, 0.55] },
  '2018-bmw-m5-standard-us-sedan-awd-8at': { character: 'sport', crossBank: true, pops: 0.3, blip: 0.5, blat: 0.3 },
  '2023-bmw-m3-competition-xdrive-edition-50-jahre-bmw-m-us-sedan-awd-8at': { character: 'sport', pops: 0.4, blip: 0.5, blat: 0.3 },
  '2020-bmw-m340i-xdrive-us-sedan-awd-8at': { character: 'standard', pops: 0.25, blip: 0.3, blat: 0.15 },
  '2022-audi-rs-3-us-sedan-awd-7dct': { character: 'sport', pops: 0.6, blat: 0.9, blip: 0.8 },
  '2017-alfa-romeo-giulia-quadrifoglio-us-sedan-rwd-8at': { character: 'sport', pops: 0.6, blip: 0.5, blat: 0.3 },
  '2024-acura-tlx-type-s-us-sedan-awd-10at': { character: 'standard', blip: 0.3 },
  '2021-skoda-octavia-combi-rs-2-0-tsi-dsg-de-wagon-fwd-7dct': { character: 'standard', pops: 0.1, blat: 0.6, blip: 0.6 },
  '2021-audi-rs-6-avant-us-wagon-awd-8at': { character: 'sport', pops: 0.5, blip: 0.5, blat: 0.3 },
  '2018-mercedes-amg-e-63-s-wagon-4matic-us-wagon-awd-9mct': { character: 'sport', pops: 0.9, blat: 0.9, blip: 0.8 },
  '2020-volvo-v60-t8-polestar-engineered-us-wagon-awd-8at': { character: 'refined', sc: [22, 0.3] },
  '2025-bmw-m5-touring-us-wagon-awd-8at': { character: 'sport', crossBank: true, pops: 0.25, blip: 0.5, blat: 0.25 },
  '1993-toyota-supra-turbo-us-coupe-rwd-6mt': { character: 'sport', bov: 0.55, flutter: 0.2, blip: 0.4, pops: 0.1 },
  '2023-toyota-gr-supra-a91-mt-edition-us-coupe-rwd-6mt': { character: 'sport', pops: 0.4, blip: 0.6 },
  '2022-toyota-gr86-premium-us-coupe-rwd-6mt': { character: 'standard', intake: 0.6, blip: 0.35 },
  '2022-subaru-brz-limited-6at-us-coupe-rwd-6at': { character: 'standard', intake: 0.6, blip: 0.3 },
  '2016-mazda-mx-5-miata-club-us-conv-rwd-6mt': { character: 'standard', intake: 0.6, blip: 0.35 },
  '2024-mazda-mx-5-miata-rf-club-us-conv-rwd-6mt': { character: 'standard', intake: 0.6, blip: 0.35 },
  '2000-honda-s2000-us-conv-rwd-6mt': { character: 'track', intake: 0.85, blip: 0.4 },
  '2023-nissan-z-performance-9at-us-coupe-rwd-9at': { character: 'sport', pops: 0.2, blip: 0.5 },
  '2018-nissan-gt-r-track-edition-us-coupe-awd-6dct': { character: 'sport', blat: 0.4, bov: 0.4, flutter: 0.15, whistle: 0.6, pops: 0.2 },
  '2018-audi-tt-rs-coupe-us-coupe-awd-7dct': { character: 'sport', pops: 0.6, blat: 0.9, blip: 0.8, flap: { hz: 690, q: 3, db: 10, openLoad: 0.55, openDb: 0 } },
  '2018-alpine-a110-premiere-edition-it-coupe-rwd-7dct': { character: 'sport', pops: 0.6, blat: 0.7 },
  '2023-bmw-m2-carbon-package-6mt-us-coupe-rwd-6mt': { character: 'sport', pops: 0.4, blip: 0.6 },
  '2022-porsche-718-cayman-gt4-rs-us-coupe-rwd-7dct': { character: 'track', intake: 1, pops: 0.3, blat: 0.5, blip: 0.9 },
  '2022-porsche-911-gt3-gt3-pdk-us-coupe-rwd-7dct': { character: 'track', intake: 0.85, pops: 0.3, blat: 0.5, blip: 0.9 },
  '2021-porsche-911-turbo-s-turbo-s-coupe-us-coupe-awd-8dct': { character: 'sport', whoosh: 0.6, pops: 0.2, blat: 0.3 },
  '2020-chevrolet-corvette-stingray-z51-fe4-us-coupe-rwd-8dct': { character: 'muscle', pops: 0.3, blat: 0.4, blip: 0.7 },
  '2023-chevrolet-corvette-z06-z07-carbon-fiber-aero-us-coupe-rwd-8dct': { character: 'track', intake: 0.8, pops: 0.3, blat: 0.5, blip: 0.9 },
  '2020-ford-mustang-shelby-gt500-carbon-fiber-track-package-us-coupe-rwd-7dct': { character: 'muscle', pops: 0.4, blat: 0.6, blip: 0.8, sc: [18, 0.6] },
  '2018-chevrolet-camaro-zl1-1le-us-coupe-rwd-6mt': { character: 'muscle', pops: 0.3, blip: 0.7, sc: [18, 0.5] },
  '2019-dodge-challenger-srt-hellcat-redeye-widebody-us-coupe-rwd-8at': { character: 'muscle', pops: 0.3, blip: 0.3, sc: [16, 0.8] },
  '2022-hyundai-kona-n-us-cuv-fwd-8dct': { character: 'sport', pops: 0.9, blat: 0.8, blip: 0.8 },
  '2018-jeep-grand-cherokee-trackhawk-us-suv-awd-8at': { character: 'muscle', pops: 0.2, sc: [16, 0.6], system: 3.6 },
  '2018-alfa-romeo-stelvio-quadrifoglio-us-suv-awd-8at': { character: 'sport', pops: 0.5, blip: 0.5, blat: 0.3 },
  '2021-porsche-macan-gts-us-suv-awd-7dct': { character: 'sport', pops: 0.6, blat: 0.5, blip: 0.8 },
  '2021-ford-f-150-raptor-supercrew-37-performance-package-us-pickup-4wd-10at': { character: 'standard', whoosh: 0.5, system: 4.2 },
  '2012-lexus-lfa-us-coupe-rwd-6amt': { character: 'track', intake: 1, blat: 1, blip: 1, pops: 0.25, imbalance: 1.6, howl: { hz: 370, q: 2, db: 10, fromRev: 0.45, noiseCut: 0.85, intake: 1 } },
  '2018-mclaren-720s-coupe-us-coupe-rwd-7dct': { character: 'hyper', pops: 0.4, blat: 0.7, whoosh: 0.6, bov: 0.4 },
  '2018-lamborghini-huracan-performante-lp-640-4-us-coupe-awd-7dct': { character: 'track', intake: 0.8, pops: 0.7, blat: 0.8, blip: 1, imbalance: 1.2, howl: { hz: 335, q: 1.8, db: 8, fromRev: 0.45, noiseCut: 0.7, intake: 0.8 } },
  '2017-acura-nsx-us-coupe-awd-9dct': { character: 'sport', intake: 0.5, blat: 0.4, blip: 0.7 },
  '2021-ferrari-sf90-stradale-assetto-fiorano-us-coupe-awd-8dct': { character: 'hyper', pops: 0.3, blat: 0.7, blip: 0.9 },
  '2008-bugatti-veyron-16-4-us-coupe-awd-7dct': { character: 'hyper', whoosh: 0.8, bov: 0.7, flutter: 0.25, blat: 0.3, blip: 0.6 },
  '2017-bugatti-chiron-eu-coupe-awd-7dct': { character: 'hyper', whoosh: 0.8, bov: 0.7, flutter: 0.25, blat: 0.3, blip: 0.6 },
  '2006-koenigsegg-ccx-eu-coupe-rwd-6mt': { character: 'hyper', pops: 0.4, blip: 0.4, sc: [60, 0.35] },
  '2022-bugatti-chiron-super-sport-us-coupe-awd-7dct': { character: 'hyper', whoosh: 0.8, bov: 0.7, flutter: 0.25, blat: 0.3, blip: 0.6 },
  '2005-porsche-carrera-gt-de-convertible-rwd-6mt': { character: 'track', intake: 0.9, pops: 0.3, blip: 0.4 },
  '2018-bugatti-chiron-sport-us-coupe-awd-7dct': { character: 'hyper', whoosh: 0.8, bov: 0.7, flutter: 0.25, blat: 0.3, blip: 0.6 },
  '2020-bugatti-chiron-pur-sport-eu-coupe-awd-7dct': { character: 'hyper', whoosh: 0.8, bov: 0.7, flutter: 0.25, blat: 0.35, blip: 0.6 },
  '2010-bugatti-veyron-16-4-super-sport-us-coupe-awd-7dct': { character: 'hyper', whoosh: 0.8, bov: 0.7, flutter: 0.25, blat: 0.3, blip: 0.6 },
  '1994-mclaren-f1-uk-coupe-rwd-6mt': { character: 'track', intake: 0.9, pops: 0.2, blip: 0.4 },
};

/** Exhaust and induction character per tuning intent. */
const CHARACTER: Record<Character, {
  muffler: readonly [number, number];
  rasp: number;
  intake: number;
  formantDb: readonly [number, number, number];
  pulseLoadDeg: number;
  width: number;
}> = {
  refined: { muffler: [1000, 1700], rasp: 0.28, intake: 0.25, formantDb: [2.5, 2.5, 0.5], pulseLoadDeg: 26, width: 0.3 },
  standard: { muffler: [1250, 2300], rasp: 0.42, intake: 0.35, formantDb: [2.5, 3, 1.5], pulseLoadDeg: 24, width: 0.4 },
  sport: { muffler: [1350, 3000], rasp: 0.6, intake: 0.45, formantDb: [2.5, 3.5, 2.5], pulseLoadDeg: 22, width: 0.55 },
  track: { muffler: [1900, 4800], rasp: 0.8, intake: 0.7, formantDb: [2, 3.5, 3.5], pulseLoadDeg: 19, width: 0.6 },
  muscle: { muffler: [950, 2700], rasp: 0.62, intake: 0.4, formantDb: [3.5, 3.5, 2], pulseLoadDeg: 25, width: 0.7 },
  hyper: { muffler: [1300, 3600], rasp: 0.65, intake: 0.55, formantDb: [2.5, 3.5, 3], pulseLoadDeg: 21, width: 0.65 },
};

const GEARBOX: Record<TransmissionType, { handoff: Handoff; blat: number; blip: number; clunk: number; retard: number }> = {
  'torque-converter-automatic': { handoff: 'converter', blat: 0, blip: 0.3, clunk: 0, retard: 0.34 },
  'dual-clutch': { handoff: 'dual-clutch', blat: 0.4, blip: 0.6, clunk: 0.45, retard: 0.25 },
  'multi-clutch': { handoff: 'multi-clutch', blat: 0.7, blip: 0.7, clunk: 0.4, retard: 0.28 },
  'automated-manual': { handoff: 'single-clutch', blat: 0.8, blip: 0.8, clunk: 0.7, retard: 0.3 },
  manual: { handoff: 'clutch', blat: 0.2, blip: 0.35, clunk: 0.25, retard: 0.2 },
  cvt: { handoff: 'cvt', blat: 0, blip: 0, clunk: 0, retard: 0 },
  'direct-drive': { handoff: 'cvt', blat: 0, blip: 0, clunk: 0, retard: 0 },
};

const ms = (x: number) => x / 1000;

/** Firing slots for an engine layout: even spacing, bank routing that gives each family its pulse pattern. */
function firingSlots(p: SoundProfile, note: CarNote | undefined): { slots: FiringSlot[]; dualExhaust: boolean; crossFeed: number } {
  const base = layoutSlots(p, note);
  const imbalance = note?.imbalance ?? 0;
  if (imbalance <= 0) return base;
  // Fixed per-cylinder pattern (pulse strength ±, runner timing +): every half order of the cycle appears.
  const strength = [0.9, -0.55, 0.35, -1, 0.7, -0.25, 0.15, -0.8, 1, -0.45, 0.5, -0.7, 0.2, -0.3, 0.8, -0.6];
  const timing = [0, 0.7, 0.25, 1, 0.45, 0.85, 0.1, 0.6, 0.35, 0.95, 0.5, 0.2, 0.75, 0.05, 0.9, 0.4];
  return {
    ...base,
    slots: base.slots.map((s, k) => ({ ...s, weight: s.weight * (1 + 0.12 * imbalance * strength[k % 16]), delayS: s.delayS + ms(0.22 * imbalance * timing[k % 16]) })),
  };
}

function layoutSlots(p: SoundProfile, note: CarNote | undefined): { slots: FiringSlot[]; dualExhaust: boolean; crossFeed: number } {
  const n = Math.max(1, p.cylinders);
  const even = (k: number) => k / n;
  const slot = (k: number, bank: 0 | 1, delayMs = 0, weight = 1): FiringSlot => ({ phase: even(k), bank, delayS: ms(delayMs), weight });
  // Small manufacturing spread so no two cylinders are identical.
  const spread = [1, 0.97, 1.025, 0.985, 1.015, 0.975, 1.01, 0.99, 1.02, 0.98, 1.005, 0.995, 1.012, 0.988, 1.008, 0.992];
  const w = (k: number) => spread[k % spread.length];
  if (p.layout === 'flat' && n === 4) {
    // Firing 1-3-2-4: two pulses on the left bank, then two on the right.
    const delays = note?.rumble ? [0, 1.45, 0.3, 1.15] : [0, 0.15, 0.05, 0.1];
    return { slots: [0, 0, 1, 1].map((b, k) => slot(k, b as 0 | 1, delays[k], w(k))), dualExhaust: false, crossFeed: 0 };
  }
  if (p.layout === 'inline') {
    if (n === 5) {
      // 1-2-4-5-3: uneven runner lengths into one manifold give the five-cylinder warble.
      const delays = [0, 0.32, 0.68, 0.18, 0.5];
      const imbalance = [1, 0.93, 1.07, 0.96, 1.04];
      return { slots: delays.map((d, k) => slot(k, 0, d, imbalance[k])), dualExhaust: false, crossFeed: 0 };
    }
    // Twin-scroll / two three-cylinder groups alternate between two merged scrolls.
    const twoScroll = n === 4 || n === 6;
    return { slots: Array.from({ length: n }, (_, k) => slot(k, (twoScroll ? k % 2 : 0) as 0 | 1, 0.04 * (k % 3), w(k))), dualExhaust: false, crossFeed: 0 };
  }
  if (p.crossPlane && !note?.crossBank) {
    // Cross-plane V8 (1-8-4-3-6-5-7-2): each bank fires unevenly, the burble.
    const banks = [0, 1, 1, 0, 1, 0, 0, 1] as const;
    return { slots: banks.map((b, k) => slot(k, b, 0.05 * (k % 2), w(k))), dualExhaust: true, crossFeed: 0.22 };
  }
  // Flat-plane V8, cross-bank hot-V, V6, flat-6, V10, V12, W16: banks alternate, each side even.
  return { slots: Array.from({ length: n }, (_, k) => slot(k, (k % 2) as 0 | 1, 0.03 * (k % 3), w(k))), dualExhaust: true, crossFeed: p.layout === 'w' ? 0.35 : 0.12 };
}

function engineVoicing(spec: VehicleSpec, p: SoundProfile, virtual: boolean): EngineVoicing {
  const note = virtual ? VIRTUAL_N_NOTE : NOTES[spec.id];
  const character = note?.character ?? 'standard';
  const ch = CHARACTER[character];
  const { slots, dualExhaust, crossFeed } = firingSlots(p, note);
  const n = p.cylinders;
  const litres = p.displacementCc / 1000;
  const turbo = p.turboCount > 0;
  const gb = GEARBOX[p.transmission];
  // Bigger engines and bigger cars: longer pipes and lower formants.
  const size = Math.sqrt(Math.max(1, litres) / 2);
  const formantScale = 1 / Math.sqrt(size);
  const lowHz = (p.crossPlane ? 80 : 100) * formantScale;
  const midHz = (n >= 8 ? 300 : 360) * formantScale;
  const highHz = character === 'track' ? 2300 : character === 'refined' ? 1500 : 1800;
  const atmoBov = note?.bov ?? 0;
  return {
    kind: 'engine',
    family: `${virtual ? 'Simulated ' : ''}${turbo ? (p.turboCount > 1 ? 'Twin/quad-turbo ' : 'Turbo ') : p.supercharged ? 'Supercharged ' : 'NA '}${layoutLabel(p)} (${character})`,
    slots,
    dualExhaust,
    crossFeed,
    idleRpm: p.idleRpm,
    redlineRpm: p.redlineRpm,
    limitRpm: p.maxRpm,
    maxMapBar: 1.013 + p.maxBoostBar,
    pulse: { idleDeg: 34, loadDeg: ch.pulseLoadDeg, overrunDeg: 30 },
    cov: { idle: p.crossPlane ? 0.13 : n <= 3 ? 0.12 : 0.09, load: 0.04 },
    header: { lengthM: n >= 8 ? 0.75 : n <= 3 ? 0.5 : 0.62, feedback: 0.3 },
    system: { lengthM: note?.system ?? 2.4 + 0.45 * size, feedback: -0.2 },
    muffler: { closedHz: ch.muffler[0], openHz: ch.muffler[1], q: 0.65 },
    formants: [
      { hz: lowHz, q: 1.1, db: ch.formantDb[0] },
      { hz: midHz, q: 1.4, db: ch.formantDb[1] },
      { hz: highHz, q: 1.8, db: ch.formantDb[2] },
    ],
    tailHz: 60,
    rasp: ch.rasp,
    turbine: turbo ? (p.turboCount >= 4 ? 0.7 : 0.55) : 0,
    intake: { level: note?.intake ?? ch.intake, hz: 230 * formantScale, noiseHz: character === 'track' ? 1500 : 1150 },
    mech: { level: 0.35, hz: 1100, tick: 0.4, injector: p.portInjection ? 0.05 : 0.45 },
    turbo: turbo
      ? {
          whistle: note?.whistle ?? (p.turboCount >= 4 ? 0.35 : 0.22),
          whoosh: note?.whoosh ?? 0.35,
          whistleHz: p.turboCount >= 4 ? [1400, 4200] : litres > 3 ? [1700, 5000] : [2200, 6400],
          bov: atmoBov || 0.22,
          bovHz: atmoBov ? 3200 : 1800,
          flutter: note?.flutter ?? 0,
        }
      : null,
    supercharger: note?.sc ? { order: note.sc[0], level: note.sc[1] } : p.supercharged ? { order: 18, level: 0.4 } : null,
    pops: note?.pops ?? 0,
    ...(note?.howl ? { howl: note.howl } : {}),
    ...(note?.flap ? { flap: note.flap } : {}),
    gearbox: { ...gb, blat: note?.blat ?? gb.blat, blip: note?.blip ?? gb.blip },
    width: dualExhaust ? ch.width : ch.width * 0.6,
    level: 1,
  };
}

function layoutLabel(p: SoundProfile): string {
  const n = p.cylinders;
  if (p.layout === 'inline') return `inline-${n}`;
  if (p.layout === 'flat') return `flat-${n}`;
  if (p.layout === 'w') return `W${n}`;
  return n === 8 ? (p.crossPlane ? 'cross-plane V8' : 'flat-plane V8') : `V${n}`;
}

/** Hyundai N Active Sound+ while N e-Shift runs: modelled on the N 2.0 T-GDi with its DCT. */
const VIRTUAL_N_NOTE: CarNote = { character: 'sport', pops: 0.9, blat: 0.8, blip: 0.8 };

/** Motor families: order sets per drive unit (estimates; published acoustic data does not exist). */
const MOTOR_NOTES: Record<string, { orders: number[]; gains: number[]; mesh: number; inverterHz: number; hum: number }> = {
  '2020-porsche-taycan-turbo-s-us-sedan-awd-ev2': { orders: [8, 16, 48], gains: [1, 0.55, 0.3], mesh: 23, inverterHz: 8200, hum: 0.6 },
  '2025-hyundai-ioniq-5-n-us-cuv-awd-ev': { orders: [8, 16, 24], gains: [1, 0.5, 0.35], mesh: 21, inverterHz: 9000, hum: 0.55 },
  '2021-tesla-model-s-plaid-us-liftback-awd-ev': { orders: [6, 12, 36], gains: [1, 0.6, 0.35], mesh: 19, inverterHz: 9500, hum: 0.5 },
  '2024-lucid-air-sapphire-us-sedan-awd-ev': { orders: [8, 24, 40], gains: [1, 0.45, 0.25], mesh: 22, inverterHz: 10000, hum: 0.5 },
  '2024-tesla-model-3-performance-us-sedan-awd-ev': { orders: [6, 12, 30], gains: [1, 0.6, 0.3], mesh: 19, inverterHz: 8800, hum: 0.55 },
  '2023-kia-ev6-gt-us-cuv-awd-ev': { orders: [8, 16, 24], gains: [1, 0.5, 0.35], mesh: 21, inverterHz: 9000, hum: 0.55 },
  '2022-rivian-r1t-launch-edition-us-pickup-awd-ev': { orders: [8, 16, 32], gains: [1, 0.5, 0.3], mesh: 25, inverterHz: 8000, hum: 0.7 },
  '2022-rimac-nevera-eu-coupe-awd-ev': { orders: [8, 16, 48], gains: [1, 0.6, 0.4], mesh: 27, inverterHz: 10000, hum: 0.5 },
};

function motorVoicing(spec: VehicleSpec, p: SoundProfile): MotorVoicing {
  const note = MOTOR_NOTES[spec.id] ?? { orders: [8, 16, 24], gains: [1, 0.5, 0.3], mesh: 21, inverterHz: 9000, hum: 0.55 };
  const count = Math.max(1, p.motorCount);
  return {
    kind: 'motor',
    family: `${count}-motor electric drive`,
    maxRpm: p.maxRpm,
    motors: Array.from({ length: count }, (_, i) => ({
      orders: note.orders,
      gains: note.gains,
      detune: i * 0.011 * (i % 2 ? 1 : -1),
      pan: count === 1 ? 0 : (i / (count - 1)) * 2 - 1,
    })),
    mesh: { order: note.mesh, level: 0.8 },
    inverter: { hz: note.inverterHz, level: 0.6, polePairs: 4 },
    hum: note.hum,
    level: 1,
  };
}

/** Owner cars: individually voiced from what is known about each powertrain. */
const OWNER_VOICINGS: Record<string, (p: SoundProfile) => EngineVoicing> = {
  /**
   * 2016 Lexus IS 200t: 8AR-FTS 2.0 turbo I4 (twin-scroll, D-4ST direct + port injection) with the
   * Aisin 8-speed torque-converter automatic. Longitudinal RWD car with a long system (centre and rear
   * mufflers, a tip each side): deep, muted drone, smooth top end, a quiet recirculating bypass valve,
   * injector tick at idle. Downshifts get a rounded rev match and a soft settle through the converter;
   * a kickdown flares the engine under load before the clutch grabs.
   */
  'lexus-is200t-2016-tw': (p) => ({
    kind: 'engine',
    family: '8AR-FTS turbo inline-4, Aisin 8AT (owner car)',
    slots: [0, 1, 0, 1].map((bank, k) => ({ phase: k / 4, bank: bank as 0 | 1, delayS: ms([0, 0.12, 0.05, 0.1][k]), weight: [1, 0.97, 1.02, 0.985][k] })),
    dualExhaust: false,
    crossFeed: 0,
    idleRpm: p.idleRpm,
    redlineRpm: p.redlineRpm,
    limitRpm: p.maxRpm,
    maxMapBar: 1.013 + p.maxBoostBar,
    pulse: { idleDeg: 36, loadDeg: 26, overrunDeg: 32 },
    cov: { idle: 0.09, load: 0.035 },
    header: { lengthM: 0.7, feedback: 0.3 },
    system: { lengthM: 3.3, feedback: -0.22 },
    muffler: { closedHz: 1100, openHz: 1900, q: 0.6 },
    formants: [
      { hz: 88, q: 1.1, db: 2.5 },
      { hz: 300, q: 1.4, db: 3 },
      { hz: 1450, q: 2, db: 1.5 },
    ],
    tailHz: 55,
    rasp: 0.32,
    turbine: 0.55,
    intake: { level: 0.35, hz: 210, noiseHz: 1100 },
    mech: { level: 0.35, hz: 1050, tick: 0.35, injector: 0.55 },
    turbo: { whistle: 0.2, whoosh: 0.32, whistleHz: [2300, 6200], bov: 0.22, bovHz: 1700, flutter: 0 },
    supercharger: null,
    pops: 0,
    gearbox: { handoff: 'converter', blat: 0, blip: 0.45, clunk: 0, retard: 0.34 },
    width: 0.35,
    level: 1,
  }),
  /**
   * 2016+ Škoda Superb Combi 280 4x4: EA888 Gen 3 2.0 TSI (206 kW, exhaust manifold cast into the head,
   * single turbo) with the DQ250 wet six-speed DSG. Transverse engine, shorter system: a brighter,
   * buzzier mid-range with the TSI rasp up top. The DSG cuts ignition through each loaded upshift
   * (a soft blat on this stock exhaust), gives its downshifts a short, sharp blip and engages with a
   * tight, quick handoff.
   */
  'skoda-superb-combi-lk-280': (p) => ({
    kind: 'engine',
    family: 'EA888 Gen 3 2.0 TSI inline-4, DQ250 DSG (owner car)',
    slots: [0, 1, 2, 3].map((k) => ({ phase: k / 4, bank: 0, delayS: ms([0, 0.05, 0.08, 0.03][k]), weight: [1, 0.98, 1.015, 0.99][k] })),
    dualExhaust: false,
    crossFeed: 0,
    idleRpm: p.idleRpm,
    redlineRpm: p.redlineRpm,
    limitRpm: p.maxRpm,
    maxMapBar: 1.013 + p.maxBoostBar,
    pulse: { idleDeg: 32, loadDeg: 23, overrunDeg: 30 },
    cov: { idle: 0.08, load: 0.04 },
    header: { lengthM: 0.55, feedback: 0.32 },
    system: { lengthM: 2.8, feedback: -0.2 },
    muffler: { closedHz: 1350, openHz: 2300, q: 0.65 },
    formants: [
      { hz: 112, q: 1.2, db: 2 },
      { hz: 380, q: 1.5, db: 3.5 },
      { hz: 1900, q: 1.8, db: 2.2 },
    ],
    tailHz: 65,
    rasp: 0.48,
    turbine: 0.55,
    intake: { level: 0.3, hz: 240, noiseHz: 1250 },
    mech: { level: 0.4, hz: 1200, tick: 0.45, injector: 0.6 },
    turbo: { whistle: 0.16, whoosh: 0.35, whistleHz: [2500, 6800], bov: 0.2, bovHz: 1900, flutter: 0 },
    supercharger: null,
    pops: 0,
    gearbox: { handoff: 'dual-clutch', blat: 0.42, blip: 0.6, clunk: 0.5, retard: 0.25 },
    width: 0.25,
    level: 1,
  }),
};

/** Whether the car has its own voicing (otherwise an engine-family fallback). */
export function isOwnerVoiced(id: string): boolean {
  return id in OWNER_VOICINGS;
}

export function voicingFor(spec: VehicleSpec, virtualShift = false): Voicing {
  const p = soundProfile(spec, virtualShift);
  if (p.cylinders === 0) return motorVoicing(spec, p);
  const owner = !virtualShift ? OWNER_VOICINGS[spec.id] : undefined;
  return owner ? owner(p) : engineVoicing(spec, p, virtualShift);
}

/** Key for per-voicing calibration (the Ioniq's simulated engine is calibrated separately). */
export function voicingKey(spec: VehicleSpec, virtualShift = false): string {
  return virtualShift && spec.electric?.virtualShift ? `${spec.id}#virtual` : spec.id;
}
