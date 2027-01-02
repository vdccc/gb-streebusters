import { expect, test } from 'bun:test';
import { activeMods, catalogue } from '../../scripts/balance';
import { ATTACK_IDS, GEAR_IDS, SUPPORT_IDS, WATER_IDS } from '../expansion/ids';
import { tune } from '../nozzle-pair';
import { scriptedInput } from './controllers';
import {
  binary,
  binarySize,
  byParticipant,
  clearance,
  confirmationSize,
  critical95,
  experiment,
  factorial,
  paired,
  type Experiment,
} from './experiments';
import { fixture } from './fixtures';
import { humanQueue, type Participant } from './policies';
import { pin, restore } from './replay';
import { validateScenario, type TrialSpec } from './scenario';
import { TrialSession } from './session';

// NIST/SEMATECH Student-t upper-tail table, alpha=.025 (odd and even df).
test('critical values, paired spread and precommitted stopping size', () => {
  for (const [df, t] of [
    [1, 12.706205],
    [2, 4.302653],
    [9, 2.262157],
    [30, 2.042272],
    [120, 1.97993],
  ])
    expect(critical95(df)).toBeCloseTo(t, 5);
  const summary = paired([8, 10, 12], 5);
  expect(summary.sd).toBe(2);
  expect(summary.interval![0]).toBeCloseTo(5.0317, 3);
  expect(summary.verdict).toBe('above');
  expect(paired([11], 5).interval).toBeNull();
  expect(paired([10, 10], 5).verdict).toBe('inconclusive');
  expect(confirmationSize(15)).toMatchObject({ approximate: 71, refined: 73 });
  expect(() => confirmationSize(0)).toThrow('pilot');
});

test('exact discordance, deterministic paired bootstrap and competing endpoints count all starts', () => {
  const pairs: [boolean, boolean][] = [
    [true, true],
    [false, false],
    [true, false],
    ...Array(7).fill([false, true]),
  ];
  const result = binary(pairs);
  expect(result).toMatchObject({ n: 10, both: 1, neither: 1, up: 7, down: 1, difference: 0.6 });
  expect(result.p).toBeCloseTo(18 / 256, 12);
  const unanimous = binary(Array(6).fill([false, true]));
  expect(unanimous.p).toBeCloseTo(2 / 64, 12);
  expect(binary(pairs).interval).toEqual(result.interval);
  expect(binarySize(0.25, 0.1)).toBeGreaterThan(binarySize(0.15, 0.1));
  const report = clearance([
    { tick: 300, outcome: 'clear' },
    { tick: 1800, outcome: 'censored' },
    { tick: 30, outcome: 'disconnect' },
    { tick: 3, outcome: 'defeat' },
  ]);
  expect(report.bounds).toEqual([0.25, 0.5]);
  expect(report.curve[2]).toMatchObject({
    tick: 300,
    clear: 1,
    defeat: 1,
    disconnect: 1,
    fraction: 0.25,
  });
  expect(factorial(50, 60, 55, 80)).toMatchObject({ interaction: 15, addAToB: 25 });
});

test('human strata balance within input group; repeats do not overweight a player', () => {
  const people: Participant[] = Array.from({ length: 8 }, (_, i) => ({
    label: `p${i}`,
    input: i < 4 ? 'touch' : 'mouse',
    experience: 'new',
    short: true,
    reduced: false,
  }));
  const trials = humanQueue(people, 31);
  for (const input of ['mouse', 'touch']) {
    const group = trials.filter((t) => t.person.input === input);
    expect(group.map((t) => t.order).sort()).toEqual(['AB', 'AB', 'BA', 'BA']);
  }
  expect(humanQueue(people, 31, true).every((t) => t.order.length === 1)).toBe(true);
  expect(() => humanQueue([people[0], people[0]], 31)).toThrow('repeated');
  const averages = byParticipant(
    [
      { label: 'a', a: 1, b: 5 },
      { label: 'a', a: 4, b: 6 },
      { label: 'b', a: 0, b: 9 },
    ],
    1,
  );
  expect(averages).toMatchObject({ n: 2, mean: 6 });
});

function plan(spec: TrialSpec): Experiment {
  return { name: 'line', arms: [{ spec }], metric: 'rear', margin: 5, guardrails: [] };
}

test('recorded A/A is stable through pause and quarter speed; Stitch pays for rear damage on the same prefix', () => {
  const spec = { ...fixture('F2'), horizon: 52 };
  const s = new TrialSession(spec);
  for (let tick = 0; tick < 45; tick++) {
    if (tick === 12) {
      s.action({ kind: 'pause' });
      s.action({ kind: 'resume' });
    }
    s.advance(scriptedInput(s));
  }
  const recording = pin(s);
  const base = { ...plan(spec), recording };
  const aa = experiment(base, 'aa');
  expect(aa.results[1].effective).toBe(recording.result.effective);
  expect(aa.results[0].waterSpent).toBe(recording.result.waterSpent);
  const b = { ...spec, pair: tune(spec.pair, 0, 'M01') };
  const ab = experiment({ ...base, arms: [{ spec }, { spec: b }] }, 'paired');
  const [standard, stitch] = ab.results;
  expect(standard.rear).toBe(0);
  expect(stitch.rear).toBeGreaterThan(0);
  expect(stitch.effective - stitch.rear).toBeLessThan(standard.effective);
  expect(stitch.waterSpent).toBeCloseTo(standard.waterSpent);
  expect(ab.first.contact?.tick).toBeLessThan(12);
  expect(restore(recording).combatTick).toBe(45);
});

test('reject mismatched seeds, bound an injury-ended trial, and begin a real campaign', () => {
  const spec = { ...fixture('campaign', { short: true }), control: 'reactive' as const, horizon: 12 };
  const base = plan(spec);
  expect(() =>
    experiment({ ...base, arms: [{ spec }, { spec: { ...spec, seed: 42 } }] }, 'paired'),
  ).toThrow('Unpaired seed');
  const pair = experiment({ ...base, arms: [{ spec }, { spec }] }, 'paired');
  expect(pair.results[0]).toMatchObject({ tick: 12, wave: 1, outcome: 'censored' });
  expect(pair.results[0].cpSpent).toBeGreaterThan(0);
  const fatal = fixture('F8', { variant: 'A03' });
  const fragile = { ...fatal, player: { ...fatal.player, hp: 1 }, horizon: 360 };
  const defeat = experiment(
    { ...plan(fragile), arms: [{ spec: fragile }, { spec: { ...fatal, horizon: 360 } }] },
    'paired',
  );
  expect(defeat.results[0]).toMatchObject({ retained: 0, outcome: 'defeat', denominatorTicks: 360 });
  expect(defeat.results[0].tick).toBeLessThan(360);
});

test('all 82 catalogue probes install legal equipment or place the intended role with dependencies', () => {
  const covered = new Set<string>();
  for (const entry of catalogue(41)) {
    const [a, b] = entry.arms.map((arm) => arm.spec);
    expect(validateScenario(a)).toEqual([]);
    expect(validateScenario(b)).toEqual([]);
    const enabled: string[] = [
      ...b.pair.slots,
      ...b.pair.mutators,
      ...b.kit,
      ...b.spawns.map((s) => s.kind),
    ];
    expect(enabled).toContain(entry.name);
    covered.add(entry.name);
  }
  expect(covered).toEqual(
    new Set([...WATER_IDS, ...activeMods, ...GEAR_IDS, ...ATTACK_IDS, ...SUPPORT_IDS]),
  );
});
