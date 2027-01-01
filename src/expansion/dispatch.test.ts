import { MACHINE_COST } from './machine-stats';
import { expect, test } from 'bun:test';
import { BEARINGS } from '../landing';
import { ATTACK_IDS, SUPPORT_IDS, isDrillOnly, type MachineId } from './ids';
import { planDispatch, LocalQueue, type DispatchPlan, type DispatchOptions } from './dispatch';

const base: DispatchOptions = {
  wave: 11,
  seed: 41,
  variationSeed: 1,
  short: false,
  route: 1,
  arc: true,
  circuit: true,
  salvage: true,
};
function seats(plan: DispatchPlan) {
  return [...plan.local, ...plan.trips.flatMap((trip) => trip.cargo)].sort(
    (a, b) => a.pack - b.pack || a.seat - b.seat,
  );
}

for (const short of [true, false]) {
  test(`dispatch accounts for paid draws, free packs, and every escort (short=${short})`, () => {
    const budget = short ? [16, 17, 18, 17, 18, 19, 18, 19, 20] : [54, 58, 62, 58, 62, 66, 62, 66, 70];
    for (let wave = 11; wave <= 19; wave++) {
      const plan = planDispatch({ ...base, wave, short });
      const all = seats(plan);
      expect(plan.budget).toBe(budget[wave - 11]);
      expect(plan.spent).toBeLessThanOrEqual(plan.budget);
      expect(all.reduce((sum, c) => sum + c.cost, 0)).toBe(plan.spent);
      expect(all.length).toBeLessThanOrEqual((short ? 12 : 36) * 4);
      expect(plan.trips[0].cargo.length).toBeGreaterThanOrEqual(4);
      expect(plan.trips[1].cargo.length).toBeGreaterThanOrEqual(4);
      expect(Object.isFrozen(plan.trips[0].cargo)).toBe(true);
      if (short) expect(plan.local.length).toBeGreaterThanOrEqual(4);
      const paid = all.filter((c) => c.cost > 0);
      const bonus = all.filter((c) => !c.cost && !c.escort);
      expect(bonus.map((c) => c.draw)).toEqual(paid.filter((c) => c.draw % 4 === 2).map((c) => c.draw));
      for (const [i, c] of all.entries()) {
        expect(c.pack * 4 + c.seat).toBe(i);
        expect(c.escort).toBe(c.seat !== 0);
        if (!c.cost) expect(['clerk', 'courier', 'sludge']).toContain(c.kind);
        if (Object.hasOwn(MACHINE_COST, c.kind)) expect(c.cost).toBe(MACHINE_COST[c.kind as MachineId]);
      }
    }
  });
}

test('seeded offers cover every district role including constrained supports, without repeat', () => {
  const reached = new Set<string>();
  for (let variationSeed = 1; variationSeed <= 64; variationSeed++) {
    let previous: DispatchPlan | undefined;
    for (let wave = 11; wave <= 19; wave++) {
      const plan = planDispatch({ ...base, wave, variationSeed, previous });
      if (previous) for (const id of previous.rotating) expect(plan.rotating).not.toContain(id);
      for (const seat of seats(plan)) if (Object.hasOwn(MACHINE_COST, seat.kind)) reached.add(seat.kind);
      previous = plan;
    }
  }
  expect(reached).toEqual(new Set([...ATTACK_IDS, ...SUPPORT_IDS].filter((id) => !isDrillOnly(id))));
});

test('disabled dependencies do not buy a machine or reroll neighboring draws', () => {
  for (const wave of [15, 16, 18, 19])
    for (let variationSeed = 1; variationSeed <= 16; variationSeed++) {
      const options = {
        ...base,
        wave,
        variationSeed,
        arc: false,
        circuit: false,
        salvage: false,
        properties: [2],
      };
      const plan = planDispatch(options);
      expect(plan).toEqual(planDispatch(options));
      for (const id of ['S07', 'S11', 'S12', 'S14']) expect(plan.rotating).not.toContain(id);
    }
});

test('the first two bearings are real ships, with opposite split destinations on the finale', () => {
  const routes = ['W NE', 'NW E', 'W E', 'N SW', 'NE W', 'N S', 'E NW', 'SW N', 'NW SE'];
  for (const [i, pair] of routes.entries()) {
    const plan = planDispatch({ ...base, wave: i + 11, properties: [0, 2] });
    const bearings = plan.trips.map((t) => t.bearing);
    expect(bearings.slice(0, 2).join(' ')).toBe(pair);
    expect(new Set(bearings.slice(0, 8))).toEqual(new Set(BEARINGS));
    if (i % 3 === 2) for (const c of seats(plan)) expect(c.propertyIndex).toBe(c.pack % 2 === 0 ? 0 : 2);
    if (i % 3 === 1)
      for (const trip of plan.trips) {
        if (trip.cargo.some((c) => plan.rotating.some((id) => id === c.kind)))
          expect(trip.minimumTick).toBeGreaterThanOrEqual(2700);
      }
  }
});

test('blocking all marked bays holds a lesson pack, then releases every original seat once', () => {
  const queue = new LocalQueue();
  for (const wave of [11, 14, 17]) {
    const plan = planDispatch({ ...base, wave, short: true });
    queue.begin(plan);
    queue.step(0, () => false);
    expect(queue.pending).toBe(true);
    const delivered: number[] = [];
    const [leader, escort] = plan.local;
    queue.step(1, (seat, at) => {
      if (at === seat.bays[0]) return false;
      delivered.push(seat.seat);
      return true;
    });
    expect(delivered).toEqual([0]);
    expect(escort.tick).toBeGreaterThan(leader.commitTick!);
    expect(plan.trips[1].minimumTick).toBeGreaterThanOrEqual(escort.tick);
    for (const tick of [escort.tick, escort.tick + 1])
      queue.step(tick, (seat) => {
        delivered.push(seat.seat);
        return true;
      });
    expect(delivered).toEqual([0, 1, 2, 3]);
    expect(queue.pending).toBe(false);
  }
});

test('changing the district budget and spacing affects only the next planned fleet', () => {
  const normal = planDispatch(base);
  const lean = planDispatch({ ...base, tuning: { wave11: { normal: 4, short: 4, spacing: 50 } } });
  expect(lean.spent).toBe(4);
  // Two one-point draws follow the staged Skater. Draw two also sends a free Courier pack.
  expect(lean.trips.map((trip) => trip.bearing)).toEqual(['W', 'NE', 'N']);
  const leaders = lean.trips.flatMap((trip) => trip.cargo.filter((seat) => !seat.escort));
  expect(leaders.map((seat) => seat.cost)).toEqual([1, 0, 1]);
  expect(leaders[1].kind).toBe('courier');
  const spaced = planDispatch({ ...base, tuning: { wave11: { normal: 54, short: 16, spacing: 50 } } });
  expect(spaced.trips[2].tick).toBeLessThan(normal.trips[2].tick);
  expect(seats(spaced)).toEqual(seats(normal));
  expect(planDispatch(base)).toEqual(normal);
});
