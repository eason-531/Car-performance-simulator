import { buildSpec, square } from '../build';
import type { CatalogEntry } from '../types';

const TOYOTA = 'https://www.toyota.com/content/dam/toyota/brochures/pdf/2023/prius_ebrochure.pdf';
/**
 * Fitted to the MotorTrend first test of this exact Limited AWD (1-ft rollout): grip to the 0–60 mph time
 * (it also stands in for the power-split launch limits the model does not resolve), efficiency to the trap.
 */
const GRIP = 0.84;
const EFF = 0.8;

/** Roster #14: 2023 Toyota Prius Limited AWD (US). */
export const entry: CatalogEntry = {
  id: "2023-toyota-prius-limited-awd-us-liftback-awd-ecvt",
  roster: 14,
  section: "Daily and sport compacts",
  make: "Toyota",
  model: "Prius",
  trim: "Limited AWD",
  modelYear: 2023,
  market: "US",
  body: "Liftback",
  bodyLabel: "Liftback",
  chassisCode: "XW60",
  aliases: [
    "Prius",
    "XW60",
    "E-Four"
  ],
  origin: "Japan",
  usage: [
    "Daily"
  ],
  drive: "AWD",
  transmission: "e-CVT",
  transmissionLabel: "Power-split e-CVT",
  powertrain: "Hybrid",
  engineLabel: "2.0 I4 hybrid (M20A-FXS) + E-Four",
  modelPath: "Hybrid",
  factory: {
    power: "196 hp (hybrid system net power, AWD)",
    torque: "139 lb-ft @ 4,400–5,200 rpm (engine)",
    curbMass: "3,340 lb (Toyota, Limited AWD)",
    zeroTo60MphS: 7.0,
    sourceId: "toyota"
  },
  sources: [
    {
      id: "toyota",
      title: "2023 Prius eBrochure (specifications)",
      publisher: "Toyota",
      url: TOYOTA,
      kind: "manufacturer"
    },
    {
      id: "test",
      title: "2023 Toyota Prius Limited AWD first test",
      publisher: "MotorTrend",
      url: "https://www.motortrend.com/reviews/2023-toyota-prius-limited-awd-first-test-review",
      kind: "road-test"
    },
    {
      id: "src2",
      title: "2023 Toyota Prius first drive",
      publisher: "Motor1",
      url: "https://www.motor1.com/reviews/626466/2023-toyota-prius-first-drive/",
      kind: "reference"
    },
    {
      id: "src3",
      title: "2023 Toyota Prius Limited review",
      publisher: "The Auto Channel (citing Car and Driver)",
      url: "https://www.theautochannel.com/news/2023/05/29/1288731-2023-toyota-prius-limited-review-by-david-colman-video.html",
      kind: "reference"
    },
    {
      id: "src4",
      title: "Intake: 2023 Toyota Prius Prime",
      publisher: "MotorTrend (via Magzter)",
      url: "https://magzter.com/fr/stories/automotive/Motor-Trend/INTAKE-2023-TOYOTA-PRIUS-PRIME",
      kind: "road-test"
    }
  ],
  benchmarks: [
    {
      id: "mt-awd",
      sourceId: "test",
      publication: "MotorTrend",
      timing: "rollout-1ft",
      timingNote: "MotorTrend subtracts a 1-ft rollout from its acceleration times.",
      results: {
        zeroTo60MphS: 7.1,
        quarterMileS: 15.4,
        quarterMileTrapMph: 92.1
      },
      conditions: {
        testMass: "3,346 lb (58/42 % front/rear)"
      },
      match: "exact",
      verification: "Figures as read from the MotorTrend first test by the Codex inspection at 564bba8 (2026-11-28); motortrend.com refuses this environment's fetch tool, so they are transcribed from that inspection rather than re-read here.",
      date: "2023"
    },
    {
      id: "cd",
      sourceId: "src3",
      publication: "Car and Driver",
      timing: "rollout-1ft",
      timingNote: "Car and Driver results since late 2019 subtract a 1-ft rollout.",
      results: {
        zeroTo60MphS: 7.1,
        quarterMileS: 15.5,
        quarterMileTrapMph: 92
      },
      conditions: {},
      match: "equivalent",
      verification: "Second-hand citation; the original page was not reachable.",
      date: "2023",
      deviation: "Front-drive Limited (194 hp), not the AWD car."
    },
    {
      id: "mt",
      sourceId: "src4",
      publication: "MotorTrend",
      timing: "rollout-1ft",
      timingNote: "MotorTrend subtracts a 1-ft rollout from its acceleration times.",
      results: {
        zeroTo60MphS: 7.2,
        quarterMileS: 15.5,
        quarterMileTrapMph: 91.7
      },
      conditions: {},
      match: "equivalent",
      verification: "Magazine excerpt.",
      date: "2023",
      deviation: "Standard (front-drive) Prius quoted in a Prius Prime story."
    }
  ],
  dataGaps: [
    "Power-split gearing (planetary and MG1 behaviour; modelled as a continuous CVT)",
    "Motor torque, reductions and battery power limit",
    "Frontal area"
  ],
  notes: [
    "Continuous e-CVT: the stock car has no stepped program, Manual mode or paddles, so Live Drive offers none; the six ratios in the gearing table are only reference points for the gear readout.",
    "Power-split approximation: the planetary e-CVT runs as the simulator's continuous CVT (a soft coupling for the launch, engine held near its power peak at full throttle) with MG2 as a front axle motor and the E-Four motor on the rear. MG1, the battery's charge state and Toyota's deployment strategy are not modelled."
  ],
  sim: buildSpec({
  id: "2023-toyota-prius-limited-awd-us-liftback-awd-ecvt",
  make: "Toyota",
  model: "Prius",
  trim: "Limited AWD",
  modelYear: 2023,
  market: "US",
  body: "Liftback",
  shortName: "Toyota Prius AWD"
}, {
    engine: { code: 'M20A-FXS', description: '2.0 L Atkinson-cycle I4', displacementCc: 1987, aspiration: 'na', idleRpm: 950, redlineRpm: 5800, revLimitRpm: 6000, power: { value: 150, unit: 'hp', rpm: [6000, 6000] }, torque: { value: 139, unit: 'lb-ft', rpm: [4400, 5200] } },
    transmission: {
      type: 'cvt', name: 'Power-split e-CVT (continuous; approximated by the CVT model)',
      gearRatios: [2.6, 1.8, 1.3, 1.0, 0.75, 0.55], finalDrive: 3.218,
      upshiftTimeS: 0.3, downshiftTimeS: 0.3, maxAutoUpshiftRpm: 5800,
      torqueConverter: { stallRpm: 3000, stallTorqueRatio: 1.5, couplingSpeedRatio: 0.85, lockupMinGear: 1 },
      cvt: { ratioLow: 2.6, ratioHigh: 0.55, ratioRatePerS: 1.0, stepRatePerS: 2.0, stepThrottle: 1.5, stepUpshiftRpm: 5800, holdRpm: 5900, partThrottleRpm: [1200, 5900], brakingRpm: 2000, simulatedSteps: false },
    },
    drivetrain: { layout: 'AWD', efficiency: EFF, frontShareRange: [0.6, 1], description: 'Engine and MG2 to the front through the power-split device; E-Four rear motor' },
    chassis: { curbMassKg: 1515, frontWeightFraction: 0.58, wheelbaseM: 2.75, lengthMm: 4600, widthMm: 1780, heightMm: 1430 },
    aero: { dragCoefficient: 0.27 },
    tires: { sizes: [square('r19', '195/50 R19', 195, 50, 19, 'Assumed Limited fitment')], compound: 'touring', gripScale: GRIP },
    speedLimiterKmh: null,
    factory: { zeroTo60MphS: 7.0 },
    hybrid: { description: 'MG2 on the front axle beside the power-split engine path; E-Four rear motor', engineFrontShare: [1, 1], axleMotors: [{ axle: 'front', peakPowerKw: 83, peakTorqueNm: 206, maxRpm: 17000, reduction: 10 }, { axle: 'rear', peakPowerKw: 30, peakTorqueNm: 84, maxRpm: 13000, reduction: 10.5 }], systemPowerKw: 146, batteryPowerKw: 45 },
    provenance: [
      { parameter: 'System output', value: '196 hp (146 kW), Limited AWD', status: 'verified', source: 'Toyota 2023 Prius eBrochure: hybrid system net power 196 hp (AWD; 194 hp FWD), read 2026-11-30', url: TOYOTA },
      { parameter: 'Transmission', value: 'Electronically controlled continuously variable transmission (ECVT), no stepped program', status: 'verified', source: 'Toyota 2023 Prius eBrochure, read 2026-11-30', url: TOYOTA },
      { parameter: 'Power split', value: 'Approximated by the simulator\'s continuous CVT model (a soft coupling for the launch; full throttle holds the engine near its power peak) plus MG2 as a front axle motor; no Manual mode or paddles', status: 'estimated', source: 'Modelling assumption: the planetary kinematics, MG1 generation, the battery\'s charge state and Toyota\'s deployment strategy are not modelled' },
      { parameter: 'Peak power', value: 'Engine 150 hp @ 6,000 rpm (system rating in the first row)', status: 'verified', source: 'Toyota 2023 Prius eBrochure, read 2026-11-30', url: TOYOTA },
      { parameter: 'Peak torque', value: 'Engine 139 lb-ft @ 4,400–5,200 rpm', status: 'verified', source: 'Toyota 2023 Prius eBrochure, read 2026-11-30', url: TOYOTA },
      { parameter: 'Hybrid motor ratings', value: 'MG2 83 kW (111 hp) permanent-magnet AC synchronous; rear motor 30 kW (40 hp) interior permanent magnet; 222 V lithium-ion battery', status: 'verified', source: 'Toyota 2023 Prius eBrochure, read 2026-11-30', url: TOYOTA },
      { parameter: 'Hybrid motor model', value: 'MG2 206 Nm through ≈ 10:1 to the front; rear motor 84 Nm through ≈ 10.5:1; battery limit 45 kW; system limit 146 kW', status: 'estimated', source: 'Motor torque, reductions and the battery power limit are not published by Toyota (bounded estimates). Hybrid model: full deployment on demand within the battery and system limits; charge state, temperature and regeneration are not modelled' },
      { parameter: 'Gear ratios', value: 'Continuous span 2.60–0.55 with final drive 3.218; six reference points for the gear readout only', status: 'estimated', source: 'A power-split device has no fixed ratios; the span is chosen so the engine can reach its peak-power speed from rest to top speed' },
      { parameter: 'Curb mass', value: '1,515 kg (3,340 lb)', status: 'verified', source: 'Toyota 2023 Prius eBrochure, Limited AWD curb weight 3,340 lb, read 2026-11-30 (MotorTrend weighed the test car at 3,346 lb)', url: TOYOTA },
      { parameter: 'Weight distribution', value: '58 / 42 % front/rear', status: 'reported', source: 'MotorTrend first test of this exact car, as read by the Codex inspection at 564bba8' },
      { parameter: 'Tire size', value: '195/50 R19', status: 'verified', source: 'Toyota 2023 Prius eBrochure (Limited: 19-in. alloy wheels, 195/50R19), read 2026-11-30', url: TOYOTA },
      { parameter: 'Dimensions', value: '4,600 × 1,783 × 1,430 mm, WB 2,751 mm (181.1 × 70.2 × 56.3 in, WB 108.3 in); modelled as 4,600 × 1,780 × 1,430, WB 2,750', status: 'verified', source: 'Toyota 2023 Prius eBrochure, read 2026-11-30', url: TOYOTA },
      { parameter: 'Drag coefficient', value: 'Cd 0.27', status: 'verified', source: 'Toyota 2023 Prius eBrochure, read 2026-11-30', url: TOYOTA },
      { parameter: 'Tire grip calibration', value: `×${GRIP}`, status: 'estimated', source: 'Fitted to the MotorTrend 0–60 mph 7.1 s of this exact car (1-ft rollout): sim 7.07 s. Below ×1 for a touring tire because it also stands in for the power-split launch (MG2 torque and traction control), which the model does not resolve' },
      { parameter: 'Drivetrain efficiency', value: `${Math.round(EFF * 1000) / 10} %`, status: 'estimated', source: 'Fitted to the MotorTrend ¼ mile 15.4 s @ 92.1 mph of this exact car (1-ft rollout): sim 15.43 s @ 92.3 mph (+0.03 s, +0.2 mph). Was 86 % set against the front-drive Limited (equivalent) with the engine held at ≈ 3,760 rpm at full throttle, which left a −3.7 mph trap residual' },
    ],
  }),
};
