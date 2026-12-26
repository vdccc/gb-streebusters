import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import type { EnemyKind } from './model';
import { cellAt, NO_CELL } from './world';

const idle = { x: 0, z: 0, aim: { x: -3.5, z: -0.5 }, spray: false, burst: false, pulse: false };

function lane(kind: EnemyKind, wave: number, gap: number) {
  const game = new Game(true, 23, false);
  game.wave = wave;
  const fight = new Fight(game);
  fight.begin(11, kind);
  while (fight.enemies.length === 0) fight.step(STEP, idle);
  const [unit] = fight.enemies;
  expect(unit.kind).toBe(kind);
  fight.clear();
  Object.assign(unit, idle.aim, { cooldown: 0, waypoint: NO_CELL, travelX: 0, travelZ: 0 });
  Object.assign(game.player, { x: unit.x + gap, z: unit.z });
  fight.enemies.push(unit);
  return {
    fight,
    game,
    unit,
    tick: (seconds = STEP) => {
      for (let i = 0; i < Math.ceil(seconds / STEP); i++) fight.step(STEP, idle);
    },
  };
}

test.each([
  ['sludge', 1, 7.7],
  ['dozer', 2, 7.5],
  ['developer', 6, 7.5],
  ['replicator', 7, 7],
] as const)('%s acquires at extended range and its attack reaches the mark', (kind, wave, reach) => {
  const { game, unit, tick } = lane(kind, wave, reach + 0.25);
  tick();
  expect(unit.target).toBeNull();
  game.player.x = unit.x + reach - 0.1;
  tick();
  expect(unit.target?.type).toBe('volley');
  expect(unit.threat!.rays.some((ray) => ray.dx > 0.99 && ray.length > reach)).toBe(true);
  tick(1.6);
  expect(game.player.hp).toBeLessThan(100);
});

test.each([
  ['drone', 7],
  ['permit', 8],
  ['fund', 8.75],
  ['market', 9.25],
] as const)('%s marks a distant player without switching to melee mid-charge', (kind, reach) => {
  const { game, unit, tick } = lane(kind, 8, reach + 0.15);
  tick();
  expect(unit.target).toBeNull();
  const mark = { x: unit.x + reach - 0.1, z: unit.z };
  Object.assign(game.player, mark);
  tick();
  expect(unit.target?.type).toBe('area');
  expect(unit.impact).toEqual(mark);
  game.player.x = unit.x + 1.2;
  tick(unit.windup + STEP);
  expect(game.player.hp).toBe(100);
  if (kind === 'drone') return;
  tick(unit.cooldown + 2 * STEP);
  expect(unit.target?.type).toBe('player');
  expect(unit.impact).toBeUndefined();
  Object.assign(game.player, mark);
  tick(unit.windup + STEP);
  expect(game.player.hp).toBe(100);
  if (kind === 'market') expect(unit.open).toBe(true);
});

test.each(['dozer', 'developer', 'replicator', 'permit', 'fund', 'market'] as const)(
  '%s does not start a long-range attack through cover',
  (kind) => {
    const { game, unit, tick } = lane(kind, 8, 6.5);
    game.map.tiles[cellAt(-0.5, -0.5)].solid = true;
    tick();
    expect(unit.target).toBeNull();
  },
);

test.each([2, 7.5])('a Roller locks at %s tiles and hits a stationary mech once', (gap) => {
  const { unit, game, tick, fight } = lane('dozer', 7, gap);
  unit.roller = true;
  tick();
  expect(unit.target?.type).toBe('roll');
  expect(unit.windup).toBeCloseTo(0.75);
  expect(unit.threat).toBeUndefined();
  expect(game.events.filter((e) => e.kind === 'spool')).toHaveLength(1);
  tick(44 * STEP);
  expect(unit.x).toBeCloseTo(idle.aim.x);
  expect(game.player.hp).toBe(100);
  for (let i = 0; i < 45 && game.player.hp === 100; i++) tick();
  expect(game.player.hp).toBe(84);
  expect(unit.roll).toBeUndefined();
  expect(unit.cooldown).toBeCloseTo(2.5);
  tick(2.4);
  expect(game.events.filter((e) => e.kind === 'hit')).toHaveLength(1);
  expect(fight.threats.bolts).toHaveLength(0);
  tick(0.2);
  expect(unit.target?.type).toBe('player');
});

test('a sidestep leaves the Roller committed to eight tiles at twelve tiles per second', () => {
  const { unit, game, tick } = lane('dozer', 4, 5);
  unit.roller = true;
  tick();
  expect(unit.roll?.length).toBeCloseTo(8);
  game.player.z += 2;
  tick(0.75);
  const start = unit.x;
  tick(0.25);
  expect(unit.x - start).toBeCloseTo(3);
  expect(unit.z).toBeCloseTo(idle.aim.z);
  for (let i = 0; i < 30 && unit.roll; i++) tick();
  expect(unit.roll).toBeUndefined();
  expect(unit.x - idle.aim.x).toBeCloseTo(8);
  expect(game.player.hp).toBe(100);
  expect(unit.cooldown).toBeCloseTo(2.5);
});

test.each([1.9, 7.6, 5])('a Roller cannot spool out of range or behind cover (gap %s)', (gap) => {
  const { unit, game, tick } = lane('dozer', 4, gap);
  unit.roller = true;
  if (gap === 5) game.map.tiles[cellAt(-0.5, -0.5)].solid = true;
  tick();
  expect(unit.roll).toBeUndefined();
  expect(unit.threat).toBeUndefined();
  expect(game.events.some((event) => event.kind === 'spool')).toBe(false);
});
