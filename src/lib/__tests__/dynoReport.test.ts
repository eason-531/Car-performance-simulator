import { describe, expect, it } from 'vitest';
import { findVehicle } from '../../data/vehicles';
import { computeDyno } from '../../physics/dyno';
import { lexus, sim, skoda } from '../../test-helpers';
import { dynoReport } from '../dynoReport';

describe('dyno printout', () => {
  it('states the same peaks as the dyno sheet, with the band, plateau, losses and boost', () => {
    const v = sim(lexus);
    const sheet = computeDyno(v);
    const r = dynoReport(sheet, 'crank');
    expect(r.peakPower).toEqual({ value: sheet.peakPowerPs, x: sheet.peakPowerRpm });
    expect(r.peakTorque).toEqual({ value: sheet.peakTorqueNm, x: sheet.peakTorqueRpm });
    expect(r.otherPeakPowerPs).toBe(sheet.peakWheelPowerPs);
    expect(r.drivetrainLossPct).toBeCloseTo((1 - v.drivetrain.efficiency) * 100, 6);
    // Power band and torque plateau bracket their peaks and lie within the sweep.
    expect(r.powerBand[0]).toBeLessThanOrEqual(r.peakPower.x);
    expect(r.powerBand[1]).toBeGreaterThanOrEqual(r.peakPower.x);
    expect(r.torquePlateau[0]).toBeLessThanOrEqual(r.peakTorque.x);
    expect(r.torquePlateau[1]).toBeGreaterThanOrEqual(r.peakTorque.x);
    expect(r.range[0]).toBeLessThanOrEqual(r.powerBand[0]);
    expect(r.range[1]).toBeGreaterThanOrEqual(r.powerBand[1]);
    expect(r.powerBandMeanPs).toBeGreaterThan(0.9 * r.peakPower.value - 1e-9);
    expect(r.powerBandMeanPs).toBeLessThanOrEqual(r.peakPower.value);
    expect(r.peakBoost!.value).toBeCloseTo(sheet.peakBoostBar, 9);
    // The Lexus holds its 350 Nm from about 1,650 to 4,400 rpm.
    expect(r.torquePlateau[0]).toBeLessThan(2000);
    expect(r.torquePlateau[1]).toBeGreaterThan(4000);
  });

  it('wheel figures: wheel peaks, the crank power as the other figure', () => {
    const sheet = computeDyno(sim(skoda));
    const r = dynoReport(sheet, 'wheel');
    expect(r.peakPower.value).toBe(sheet.peakWheelPowerPs);
    expect(r.peakTorque.value).toBe(sheet.peakWheelTorqueNm);
    expect(r.otherPeakPowerPs).toBe(sheet.peakPowerPs);
  });

  it('an electric car over road speed, or against motor rpm next to combustion cars; no boost', () => {
    const taycan = findVehicle('2020-porsche-taycan-turbo-s-us-sedan-awd-ev2')!;
    const sheet = computeDyno(sim(taycan));
    const r = dynoReport(sheet, 'crank');
    expect(r.axis).toBe('speed');
    expect(r.peakPower.x).toBe(sheet.peakPowerKmh);
    expect(r.peakBoost).toBeNull();
    const rpm = dynoReport(sheet, 'crank', 'rpm');
    expect(rpm.peakPower.x).toBe(sheet.peakPowerRpm);
    expect(rpm.range[1]).toBeGreaterThan(1000);
  });

  it('a naturally aspirated engine has no boost figure', () => {
    const lfa = findVehicle('2012-lexus-lfa-us-coupe-rwd-6amt')!;
    expect(dynoReport(computeDyno(sim(lfa)), 'crank').peakBoost).toBeNull();
  });
});
