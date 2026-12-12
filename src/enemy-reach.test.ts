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
    game,
    unit,
    tick: (seconds = STEP) => {
      for (let i = 0; i < Math.ceil(seconds / STEP); i++) fight.step(STEP, idle);
    },
  };
}

test.each([
  ['sludge', 1, 5.25],
  ['dozer', 2, 7.5],
  ['developer', 6, 7.5],
  ['replicator', 7, 7],
] as const)('%s acquires at extended range and a live bolt reaches the mark', (kind, wave, reach) => {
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
