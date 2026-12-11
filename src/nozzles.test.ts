import { expect, test } from 'bun:test';
import { Game, STEP } from './game';
import type { Input } from './model';
import { NOZZLE_ORDER, type NozzleId } from './nozzles';
import { cellAt, distance } from './world';

const spray: Input = {
  x: 0,
  z: 0,
  aim: { x: 11.5, z: 0.5 },
  spray: true,
  pulse: false,
  burst: false,
  refill: false,
};
function yard(nozzle: NozzleId) {
  const g = new Game();
  for (const tile of g.map.tiles) tile.solid = false;
  g.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(g.player, { x: 0.5, z: 0.5, nozzle });
  return g;
}
function ticks(g: Game, n: number, input: Input = spray) {
  for (let i = 0; i < n; i++) g.stepPractice(STEP, input);
}
function target(g: Game, x: number, z: number) {
  const unit: Game['enemies'][number] = {
    x,
    z,
    kind: 'clerk',
    hp: 100,
    capacity: 100,
    livery: 7,
    id: g.enemies.length + 1,
    facing: 0,
    wet: 0,
    windup: 0,
    vx: 0,
    vz: 0,
    cooldown: 0,
    waypoint: -1,
    windupDamage: 0,
    spawnClock: 1,
    offspring: 0,
    replica: false,
    escort: false,
    pursuingPlayer: false,
    target: null,
  };
  g.enemies.push(unit);
  return unit;
}

test('needle, trident and fan hit different actual formations with no pellet stacking', () => {
  for (const nozzle of ['narrow', 'triple', 'wide'] as const) {
    const g = yard(nozzle);
    const center = target(g, 4.5, 0.5);
    const fork = target(g, 4.5, 0.5 + 4 * Math.tan(0.31));
    const flank = target(g, 4.5, 0.5 + 4 * Math.tan(0.54));
    const overlap = target(g, 1, 0.52);
    ticks(g, 26);
    expect(center.hp < 100).toBe(true);
    expect(fork.hp < 100).toBe(nozzle !== 'narrow');
    expect(flank.hp < 100).toBe(nozzle === 'wide');
    expect(overlap.hp).toBeGreaterThan(82);
    const count = nozzle === 'narrow' ? 1 : nozzle === 'triple' ? 3 : 5;
    expect(g.player.streamLanes).toHaveLength(count);
    expect(
      g.events
        .filter((e) => e.kind === 'spray')
        .slice(-count)
        .map((e) => e.lane),
    ).toEqual(Array.from({ length: count }, (_, i) => i));
  }
});

test('each trident fork is clipped separately; wall stops hits and washing but the clear lane continues', () => {
  const g = yard('triple');
  g.map.tiles[cellAt(3.5, 0.5)].solid = true;
  const behind = target(g, 5.5, 0.5);
  const exposed = target(g, 5.5, 2.1);
  ticks(g, 30);
  const [middle, , right] = g.player.streamLanes;
  expect(middle.at.x).toBeCloseTo(3);
  expect(right.at.x).toBeGreaterThan(7);
  expect(behind.hp).toBe(100);
  expect(exposed.hp).toBeLessThan(100);
  expect(g.map.tiles[cellAt(5.5, 0.5)].wet).toBe(0);
  expect(g.map.tiles[cellAt(5.5, 2.1)].wet).toBeGreaterThan(0);
});

test('inertia affects range, aiming and hits, not just stream art', () => {
  const g = yard('narrow');
  const east = target(g, 4.5, 0.5),
    north = target(g, 0.5, 4.5);
  ticks(g, 1);
  expect(distance(g.player, g.player.streamEnd)).toBeLessThan(1);
  expect(east.hp).toBe(100);
  ticks(g, 22);
  expect(east.hp).toBeLessThan(100);
  const before = east.hp;
  const turn = { ...spray, aim: { x: 0.5, z: 11.5 } };
  ticks(g, 1, turn);
  expect(east.hp).toBeLessThan(before);
  expect(north.hp).toBe(100);
  ticks(g, 32, turn);
  expect(north.hp).toBeLessThan(100);
  expect(g.player.streamEnd.x).toBeCloseTo(0.5, 1);
  ticks(g, 1, { ...turn, spray: false });
  expect(g.player.streamLanes).toHaveLength(0);
});

test('rotor sweeps without input; hammer alternates recoil and rest; water is metered per valve, not lane', () => {
  for (const nozzle of NOZZLE_ORDER) {
    const g = yard(nozzle);
    const center = target(g, 2, 0.5);
    ticks(g, 8);
    const end = g.player.streamLanes[0].at.z;
    const kick = center.vx;
    ticks(g, 8);
    if (nozzle === 'hammer') {
      expect(kick).toBeGreaterThan(6);
      expect(g.player.streamLanes).toHaveLength(0);
      const rest = g.player.water;
      ticks(g, 4);
      expect(rest).toBe(g.player.water);
    }
    if (nozzle === 'rotary') {
      expect(Math.abs(g.player.streamLanes[0].at.z - end)).toBeGreaterThan(0.3);
      expect(g.player.streamLanes).toHaveLength(2);
    }
    ticks(g, nozzle === 'hammer' ? 100 : 104);
    expect(g.liters).toBeGreaterThan(14);
    expect(g.liters).toBeLessThan(21);
    expect(g.liters + g.player.water).toBeCloseTo(100, 8);
    g.player.water = 0.01;
    ticks(g, 60);
    expect(g.player.water).toBe(0);
    expect(g.liters).toBeLessThan(21.01);
  }
});
