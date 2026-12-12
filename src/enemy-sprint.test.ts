import { expect, test } from 'bun:test';
import { UNITS } from './content';
import { Fight } from './fight';
import { Game, STEP } from './game';
import type { EnemyKind } from './model';
import { cellAt, NO_CELL } from './world';

function lane(kind: EnemyKind = 'courier', short = false) {
  const game = new Game(short, 67, false);
  game.skip();
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  const fight = new Fight(game);
  Object.assign(game.player, { x: 0.5, z: 0.5 });
  const bot: Fight['enemies'][number] = {
    x: 9.5,
    z: 0.5,
    kind,
    id: 1,
    hp: UNITS[kind].hp,
    capacity: UNITS[kind].hp,
    facing: 0,
    wet: 0,
    windup: 0,
    livery: 111,
    vx: 0,
    vz: 0,
    cooldown: 0,
    waypoint: NO_CELL,
    windupDamage: 0,
    spawnClock: 5,
    offspring: 0,
    replica: false,
    escort: false,
    pursuingPlayer: false,
    target: null,
  };
  fight.enemies.push(bot);
  const idle = { x: 0, z: 0, aim: { x: 9.5, z: 0.5 }, spray: false, burst: false, pulse: false };
  function drive(ticks: number) {
    for (let i = 0; i < ticks; i++) fight.step(STEP, idle);
    return Math.hypot(bot.travelX ?? 0, bot.travelZ ?? 0);
  }
  const cruise = UNITS[kind].speed * (UNITS[kind].mass < 2 ? 1.4 : 1.2) * (short ? 1.3 : 1);
  return { game, bot, drive, cruise };
}

test.each([false, true])(
  'courier builds speed on a straight then brakes for melee (short: %j)',
  (short) => {
    const { drive, cruise, bot } = lane('courier', short);
    expect(drive(25)).toBeCloseTo(cruise);
    const ramp = drive(18);
    expect(ramp).toBeGreaterThan(cruise);
    expect(ramp).toBeLessThan(1.5 * cruise);
    expect(drive(17)).toBeCloseTo(1.5 * cruise);
    for (let i = 0; i < 80 && !bot.target; i++) drive(1);
    expect(bot.target?.type).toBe('player');
    expect(bot.sprint).toBeUndefined();
    expect(drive(1)).toBeLessThan(cruise);
  },
);

test('wet wheels lose sprint and have to earn another run-up', () => {
  const { drive, cruise, bot } = lane();
  expect(drive(60)).toBeGreaterThan(cruise);
  bot.wet = 0.2;
  expect(drive(1)).toBeLessThan(cruise);
  expect(drive(12)).toBeCloseTo(cruise);
  bot.directHit = 0.95;
  expect(drive(20)).toBeCloseTo(cruise);
});

test('a courier sheds its boost before a blocked lane and cannot cross the wall', () => {
  const { drive, cruise, bot, game } = lane();
  expect(drive(60)).toBeGreaterThan(cruise);
  const wall = Math.floor(bot.x) - 2;
  game.map.tiles[cellAt(wall + 0.5, bot.z)].solid = true;
  expect(drive(1)).toBeLessThanOrEqual(cruise);
  for (let i = 0; i < 80; i++) {
    drive(1);
    if (Math.abs(bot.z - 0.5) < 0.5 + UNITS.courier.radius)
      expect(bot.x).toBeGreaterThanOrEqual(wall + 1 + UNITS.courier.radius);
  }
});

test('turning onto a cross street cancels the sprint', () => {
  const { drive, cruise, bot, game } = lane();
  drive(60);
  game.player.x = Math.floor(bot.x) - 0.5;
  game.player.z = 8.5;
  for (let i = 0; i < 40 && !bot.travelZ; i++) drive(1);
  expect(bot.travelZ).toBeGreaterThan(0);
  expect(bot.sprint).toBeUndefined();
  expect(drive(1)).toBeLessThanOrEqual(cruise + 1e-6);
});

test.each(['clerk', 'sludge', 'drone'] as const)('%s does not get a wheel sprint', (kind) => {
  const { drive, cruise, bot } = lane(kind);
  // Check before the newly extended drone range can stop its approach to fire.
  expect(drive(25)).toBeCloseTo(cruise);
  drive(35);
  expect(bot.sprint).toBeUndefined();
});
