import { expect, test } from 'bun:test';
import type { Point } from '../model';
import { rimDistance } from '../island';
import { HEADER, VALVES, ValveBank } from './valves';

const away = { x: 0.5, z: 8.5 };
function hold(bank: ValveBank, point: Point, ticks: number) {
  for (let i = 0; i < ticks; i++) bank.occupy(point);
}

for (const pad of VALVES) {
  test(`valve ${pad.id} returns through off-tick 90 only`, () => {
    for (const delay of [61, 90, 91]) {
      const bank = new ValveBank();
      hold(bank, pad, 24);
      const ray = bank.lock(HEADER, pad, 35);
      hold(bank, away, delay);
      expect(ray.farEdge).toBe(7);
      expect(bank.discharge()).toBe(delay <= 90 ? pad.id : undefined);
      expect(bank.discharge()).toBeUndefined();
    }
  });
}

test('interruptions reset partial progress; late priming cannot rescue a miss', () => {
  const bank = new ValveBank();
  const [north] = bank.pads;
  hold(bank, north, 23);
  bank.occupy(away);
  expect(north.charge).toBe(0);
  bank.lock(HEADER, north);
  hold(bank, north, 23);
  expect(bank.discharge()).toBeUndefined();
  bank.occupy(north);
  expect(north.primed).toBe(true);
  expect(bank.discharge()).toBeUndefined();
  bank.lock(HEADER, VALVES[1]);
  expect(bank.discharge()).toBeUndefined();
  expect(north.primed).toBe(true);
});

test('re-entry refreshes grace, successful discharge while occupied requires exit', () => {
  const bank = new ValveBank();
  const [north] = bank.pads;
  hold(bank, north, 24);
  hold(bank, away, 90);
  bank.occupy({ x: north.x + 1, z: north.z });
  hold(bank, away, 90);
  bank.lock(HEADER, north);
  bank.occupy(north);
  expect(bank.discharge()).toBe(1);
  hold(bank, north, 60);
  expect(north.charge).toBe(0);
  bank.occupy(away);
  hold(bank, north, 24);
  expect(north.primed).toBe(true);
});

test('lock extends through aim, takes first live disk, and clips on the service baffle', () => {
  const bank = new ValveBank();
  const west = { x: -9, z: 0.5 };
  expect(bank.forecast(west, HEADER).candidate).toBe(2);
  const ray = bank.forecast(HEADER, VALVES[0]);
  expect(rimDistance({ x: HEADER.x, z: HEADER.z - ray.length }, 'spillway')).toBeCloseTo(0, 2);
  bank.breakBranch(2);
  expect(bank.lock(west, HEADER).candidate).toBe(3);
  expect(bank.forecast(HEADER, { x: 1.6, z: -5.5 }).candidate).toBeUndefined();
  expect(bank.forecast(HEADER, away).length).toBe(5.5);
  expect(bank.lock(away, VALVES[0], 35)).toMatchObject({ length: 2.5, candidate: undefined });
  expect(bank.lock(HEADER, { x: 5, z: 6 }, 35).length).toBe(35);
  expect(bank.lock(HEADER, VALVES[0], 4).candidate).toBeUndefined();
});

test('diversion loses to occupancy, charge, selection and the last usable branch', () => {
  const bank = new ValveBank();
  bank.occupy(VALVES[0]);
  expect(bank.divert(1, 120)).toBe(false);
  hold(bank, VALVES[0], 23);
  bank.occupy(away);
  expect(bank.divert(1, 120)).toBe(false);
  bank.lock(HEADER, VALVES[1]);
  expect(bank.divert(2, 120)).toBe(false);
  expect(bank.divert(3, 240)).toBe(true);
  expect(bank.forecast(HEADER, VALVES[2]).candidate).toBeUndefined();
  hold(bank, away, 119);
  expect(bank.pads[2].diverted).toBe(1);
  bank.occupy(away);
  expect(bank.pads[2].diverted).toBe(0);
  bank.breakBranch(1);
  bank.breakBranch(2);
  expect(bank.divert(3, 60)).toBe(false);
  bank.reset();
  expect(bank.lock(HEADER, VALVES[1]).candidate).toBe(2);
  expect(bank.discharge()).toBeUndefined();
});
