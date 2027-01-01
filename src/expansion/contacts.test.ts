import { expect, test } from 'bun:test';
import { ThreatRack, threatPattern } from '../threats';
import { clipDistance, clipSegment, type Cover } from './contacts';
import { calibration } from '../polygon/calibration.test-helper';
import { STEP } from '../game';
import { cellAt } from '../world';

const from = { x: 0, z: -3 };
const to = { x: 0, z: 3 };
const open = () => false;
const pattern = threatPattern('developer', 6)!;
function car(x: number, previous = x): Cover {
  return {
    id: 3,
    kind: 'car',
    previous: { minX: previous - 1, maxX: previous + 1, minZ: -1, maxZ: 1 },
    current: { minX: x - 1, maxX: x + 1, minZ: -1, maxZ: 1 },
  };
}

test('closed faces include endpoints, initial overlap and parallel grazing; ties use IDs', () => {
  const box = car(1);
  const screen: Cover = { ...box, id: 2, kind: 'screen' };
  for (const covers of [
    [box, screen],
    [screen, box],
  ]) {
    const hit = clipSegment(from, { x: 0, z: -1 }, 0, covers)!;
    expect(hit.fraction).toBe(1);
    expect(hit.blockerId).toBe(2);
    expect(hit.point).toEqual({ x: 0, z: -1 });
    expect(clipSegment({ x: 1, z: 0 }, to, 0, covers)?.fraction).toBe(0);
  }
  expect(clipSegment(from, to, 0, [car(1.001)])).toBeUndefined();
  expect(clipSegment(to, from, 0, [car(0)])?.normal).toEqual({ x: 0, z: 1 });
});

test('finite-width casts graze rounded corners rather than a square inflated box', () => {
  const hit = clipSegment(from, to, 0.5, [car(1.3)])!;
  expect(hit.point.z).toBeCloseTo(-1.4);
  expect(hit.normal.x).toBeCloseTo(-0.6);
  expect(hit.normal.z).toBeCloseTo(-0.8);
  expect(clipSegment(from, { x: 0, z: -1.45 }, 0.5, [car(1.3)])).toBeUndefined();
  expect(clipDistance(0, -3, 0, 1, 6, [car(1.5)], 0.5)).toBeCloseTo(2);
});

test('relative sweep catches a passing car even between two clear frames', () => {
  const crossing = [car(3, -3)];
  expect(clipSegment(from, to, 0, crossing)?.fraction).toBeCloseTo(1 / 3);
  expect(clipSegment(from, to, 0, crossing, false)).toBeUndefined();
  const stationary = { x: 0, z: 0 };
  expect(clipSegment(stationary, stationary, 0, crossing)?.normal).toEqual({ x: 1, z: 0 });
  const arriving = [car(0, 4)];
  expect(clipSegment(from, to, 0, arriving)).toBeUndefined();
  expect(clipSegment(from, to, 0, arriving, false)?.point.z).toBe(-1);
  expect(clipSegment(from, to, 0, [car(4, 0)])).toBeUndefined();
});

test.each([
  [from, to],
  [to, from],
])('warnings track current bounds; bolts stop in either direction', (start, end) => {
  const rack = new ThreatRack();
  rack.covers = [car(0, 4)];
  const fan = rack.arm(1, start, end, pattern, open)!;
  expect(fan.rays[0].length).toBeCloseTo(2);
  rack.covers = [car(4, 0)];
  rack.track(fan, start, end, pattern, 0, 0, open);
  expect(fan.rays[0].length).toBe(pattern.travel);
  rack.fire(1, fan, pattern);
  rack.covers = [car(3, -3)];
  let damage = 0;
  rack.step(6 / pattern.speed, end, open, (hp) => (damage += hp));
  expect(damage).toBe(0);
  expect(rack.bolts).toHaveLength(0);
});

test('an old warning does not cap range after cover moves away', () => {
  const rack = new ThreatRack();
  rack.covers = [car(0)];
  rack.fire(1, rack.arm(1, from, to, pattern, open)!, pattern);
  rack.covers = [car(4, 0)];
  let damage = 0;
  rack.step(6 / pattern.speed, to, open, (hp) => (damage += hp));
  expect(damage).toBe(pattern.damage);
});

test('Counterjet cannot reach across cover, and a reversed bolt stops at a newly arrived car', () => {
  const rack = new ThreatRack();
  rack.fire(1, rack.arm(1, from, to, pattern, open)!, pattern);
  const hurt = () => {
    throw new Error('unexpected player hit');
  };
  rack.step(4.5 / pattern.speed, to, open, hurt);
  rack.startCounterjet(0, -1);
  const screen = { minX: -1, maxX: 1, minZ: 2, maxZ: 2.1 };
  rack.covers = [{ id: 1, kind: 'screen', previous: screen, current: screen }];
  expect(rack.sweepCounterjet(3 / 60, to, open, [], true)).toBe(0);
  rack.covers = [];
  expect(rack.sweepCounterjet(1 / 60, to, open, [], true)).toBe(1);
  rack.covers = [car(0)];
  let reach = Infinity;
  rack.step(0.5, to, open, hurt, undefined, [], (_, travel) => {
    reach = travel;
    return false;
  });
  expect(reach).toBeCloseTo(0.5);
  expect(rack.bolts).toHaveLength(0);
});

test('a flame retracts to current cover and grows back after it clears', () => {
  const rack = new ThreatRack();
  rack.ignite(from, 0, 1);
  let damage = 0;
  const hit = (hp: number) => (damage += hp);
  rack.covers = [car(0, 4)];
  rack.step(0.3, to, open, hit);
  expect(rack.flameJet?.length).toBeCloseTo(2);
  expect(damage).toBe(0);
  rack.covers = [car(4, 0)];
  rack.step(0.2, to, open, hit);
  expect(damage).toBeGreaterThan(0);
});

test('live rail and shrapnel cannot penetrate a wall or freight car', () => {
  for (const obstacle of ['wall', 'car', 'clear']) {
    const { game, target, input } = calibration();
    const { x, z } = game.player;
    game.player.nozzle = 'hammer';
    game.player.mutator = 'railgun';
    const bounds = { minX: x - 2, maxX: x + 2, minZ: z + 1, maxZ: z + 2 };
    if (obstacle === 'wall') game.map.tiles[cellAt(x, z + 2)].solid = true;
    if (obstacle === 'car') game.covers.push({ id: 1, kind: 'car', previous: bounds, current: bounds });
    for (let i = 0; i < 120; i++) game.step(STEP, input);
    expect(game.liters).toBeGreaterThan(0);
    expect(target.hp < target.capacity).toBe(obstacle === 'clear');
  }
});
