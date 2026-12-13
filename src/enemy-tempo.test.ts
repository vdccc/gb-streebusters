import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { cellAt, NO_CELL } from './world';

const site = { x: 3.5, z: 3.5 };
const idle = { x: 0, z: 0, aim: site, spray: false, refill: false, burst: false, pulse: false };

function patrol() {
  const game = new Game(true, 1);
  const fight = new Fight(game);
  function until(done: () => boolean, seconds = 5) {
    for (let i = 0; i < seconds / STEP && !done(); i++) fight.step(STEP, idle);
    expect(done()).toBe(true);
  }
  fight.begin(11, 'clerk');
  until(() => fight.enemies.length > 0);
  const [unit] = fight.enemies;
  fight.clear();
  Object.assign(unit, { x: 3.5, z: 5.5, cooldown: 0, waypoint: NO_CELL });
  fight.enemies.push(unit);
  return { game, fight, unit, until };
}

test.each([1.24, 1.29])('clerk winds up at 1.10 tiles, then resolves the swing at %f', (gap) => {
  const { game, fight, unit, until } = patrol();
  Object.assign(game.player, { x: unit.x + 1.1, z: unit.z });
  fight.step(STEP, idle);
  expect(unit.target?.type).toBe('player');
  expect(unit.windup).toBeCloseTo(0.45);
  game.player.x = unit.x + gap;
  until(() => unit.cooldown > 0, 0.5);
  expect(unit.cooldown).toBeCloseTo(0.92 * 0.85);
  expect(game.player.hp).toBe(gap < 1.265 ? 89 : 100);
});

function unattendedTap() {
  const result = patrol();
  const { game, unit, until } = result;
  Object.assign(game.player, { x: 0.5, z: 18.5 });
  game.select('tap');
  expect(game.place(site)).toBe(true);
  until(() => unit.target?.type === 'build');
  return { ...result, tap: game.deployables[0] };
}

test('ordinary ground patrols close on and dismantle a field tap without affecting public taps', () => {
  const { game, tap, until, unit } = unattendedTap();
  expect(unit.windup).toBeCloseTo(0.45);
  until(() => !game.deployables.includes(tap));
  expect(game.obstacle(cellAt(site.x, site.z))).toBeUndefined();
  expect(game.map.taps.every((t) => t.active)).toBe(true);
});

test('returning to defend a field tap diverts an attack already winding up', () => {
  const { game, tap, until, unit } = unattendedTap();
  Object.assign(game.player, { x: unit.x + 1, z: unit.z });
  until(() => game.player.hp < 100);
  expect(tap.hp).toBe(tap.capacity);
});
