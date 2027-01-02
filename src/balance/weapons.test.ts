import { expect, test } from 'bun:test';
import { compatible, MUTATORS } from '../nozzles';
import {
  assertMutatorPlans,
  BENCHMARK_RANGES,
  measureBalance,
  MUTATOR_PLANS,
  runScenario,
  UNPLAYABLE_MUTATORS,
} from './weapons';

test('mutator plans cover every MUTATORS key once with a compatible carrier', () => {
  expect(() => assertMutatorPlans()).not.toThrow();
  const covered = [
    ...MUTATOR_PLANS.map((plan) => plan.id),
    ...UNPLAYABLE_MUTATORS.map((item) => item.id),
  ].sort();
  expect(covered.map(String)).toEqual(Object.keys(MUTATORS).sort());
  expect(compatible('conductor', 'saver')).toBe('standard');
});

test('stationary 20 s run is deterministic, spends water and leaves the soft target alive', () => {
  const options = {
    weapon: 'narrow',
    mutator: 'standard',
    range: BENCHMARK_RANGES.narrow,
    scenario: 'stationary',
  } as const;
  const first = runScenario(options);
  const second = runScenario(options);
  expect(second).toEqual(first);
  expect(first.connected).toBe(true);
  expect(first.kills).toBe(0);
  expect(first.targetHpAfter).toBeGreaterThan(0);
  expect(first.liters).toBeGreaterThan(0);
  expect(first.liters).toBeCloseTo(first.waterDelta, 6);
  expect(first.damage).toBeCloseTo(first.observedEffective, 4);
  expect(first.dps).toBeCloseTo(first.damage / 20, 8);
});

test('conductor uses capacitor instead of water and wet targets take more damage', () => {
  const dry = runScenario({
    weapon: 'conductor',
    mutator: 'standard',
    range: BENCHMARK_RANGES.conductor,
    scenario: 'stationary',
  });
  const wet = runScenario({
    weapon: 'conductor',
    mutator: 'standard',
    range: BENCHMARK_RANGES.conductor,
    scenario: 'stationary',
    keepWet: true,
  });
  expect(dry.waterExempt).toBe(true);
  expect(dry.liters).toBe(0);
  expect(dry.waterDelta).toBe(0);
  expect(dry.capacitorDrain).toBeCloseTo(552, 1);
  expect(dry.chargeEquivalentTiles).toBeCloseTo(110.4, 2);
  expect(dry.connected).toBe(true);
  expect(dry.dps).toBeCloseTo(2.56, 6);
  expect(wet.dps).toBeCloseTo(64, 6);
  expect(wet.damage / dry.damage).toBeCloseTo(25, 6);
});

test('moving run isolates Oxygenic slow and foam slow strength', () => {
  const baseW06 = runScenario({
    weapon: 'W06',
    mutator: 'standard',
    range: BENCHMARK_RANGES.W06,
    scenario: 'moving',
  });
  const oxygenic = runScenario({
    weapon: 'W06',
    mutator: 'M29',
    range: BENCHMARK_RANGES.W06,
    scenario: 'moving',
  });
  expect(baseW06.progress).toBeGreaterThan(0);
  expect(oxygenic.progress).toBeLessThan(baseW06.progress);
  expect(oxygenic.ccUptimePct).toBeGreaterThan(50);

  const standardFoam = runScenario({
    weapon: 'W01',
    mutator: 'standard',
    range: BENCHMARK_RANGES.W01,
    scenario: 'moving',
  });
  const round = runScenario({
    weapon: 'W01',
    mutator: 'M22',
    range: BENCHMARK_RANGES.W01,
    scenario: 'moving',
  });
  const diluted = runScenario({
    weapon: 'W01',
    mutator: 'M25',
    range: BENCHMARK_RANGES.W01,
    scenario: 'moving',
  });
  expect(round.progress).toBeLessThan(standardFoam.progress);
  expect(diluted.progress).toBeCloseTo(round.progress, 6);
});

test('tuned soft-target defaults pass weapon and mutator equality bands', () => {
  const report = measureBalance();
  expect(report.weaponBand.water.ratio).not.toBeNull();
  expect(report.weaponBand.water.ratio!).toBeLessThanOrEqual(1.15);
  expect(report.weaponBand.dps.ratio).not.toBeNull();
  expect(report.weaponBand.dps.ratio!).toBeLessThanOrEqual(1.15);
  expect(report.mutatorBands.ccDebuff.band.ratio).not.toBeNull();
  expect(report.mutatorBands.ccDebuff.band.ratio!).toBeLessThanOrEqual(1.3);
  expect(report.mutatorBands.damageAmp.band.ratio).not.toBeNull();
  expect(report.mutatorBands.damageAmp.band.ratio!).toBeLessThanOrEqual(1.3);
  expect(report.sanity.ok).toBe(true);
}, 15_000);
