import { expect, test } from 'bun:test';
import { Game } from '../game';
import { cellAt } from '../grid';
import type { Point } from '../model';
import { applyEdits } from '../rules';
import { buildDistrict } from './layout';
import { SPILLWAY, Spillway } from './spillway';
import { HEADER, VALVES } from './valves';

function fixture(at: Point) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.map = buildDistrict(SPILLWAY);
  game.scenery.restore([]);
  Object.assign(game.player, { x: at.x, z: at.z, water: 0 });
  const pump = new Spillway();
  function run(ticks: number) {
    for (let i = 0; i < ticks; i++) {
      pump.beforeMove(game);
      pump.step(game);
    }
  }
  function seat(kind: 'clerk' | 'drone' | 'dozer', x: number, z: number) {
    return game.spawnFixture({
      id: `${kind}-${x}`,
      kind,
      variant: 'normal',
      controller: 'passive',
      position: { x, z },
      facing: 0,
      tick: 0,
      count: 1,
      spacing: 0,
    });
  }
  return { game, pump, run, seat };
}

for (const pad of VALVES) {
  test(`pad ${pad.id} locks before a dry sidestep and returns once`, () => {
    const { game, pump, run } = fixture(pad);
    run(23);
    expect(pump.valves.pads[pad.id - 1].primed).toBe(false);
    run(1);
    expect(pump.valves.pads[pad.id - 1].primed).toBe(true);
    run(48);
    expect(pump.phase).toBe('track');
    pump.beforeMove(game);
    if (pad.id === 1) game.player.x += 3;
    else game.player.z += 3;
    pump.step(game);
    expect(pump.valves.candidate).toBe(pad.id);
    expect(pump.valves.divert(pad.id, 120)).toBe(false);
    run(59);
    expect(pump.phase).toBe('locked');
    run(1);
    expect(pump.returned).toBe(pad.id);
    expect(pump.ray?.length).toBe(7);
    expect(pump.continuation?.length).toBe(5);
    expect(game.player.water).toBe(0);
    run(11);
    expect(pump.phase).toBe('discharge');
    run(1);
    expect(pump.ray).toBeUndefined();
    expect(pump.continuation).toBeUndefined();
    run(335);
    expect(pump.phase).toBe('rest');
    run(1);
    expect(pump.phase).toBe('track');
  });
}

test('charge expiry counts the first discharge sample; exiting early resets progress', () => {
  for (const delay of [90, 91]) {
    const { pump, game, run } = fixture(VALVES[0]);
    run(133 - delay);
    game.player.z -= 2;
    run(delay);
    expect(pump.returned).toBe(delay === 90 ? 1 : undefined);
    pump.reset();
    game.player.z += 2;
    run(23);
    game.player.z -= 2;
    run(110);
    expect(pump.returned).toBeUndefined();
  }
});

test('a different valve cannot pay for a miss; raw pressure pushes once without damage', () => {
  const { pump, game, run } = fixture(VALVES[0]);
  run(71);
  game.player.x = -7.5;
  game.player.z = 0.5;
  const hp = game.player.hp;
  run(73);
  expect(pump.returned).toBeUndefined();
  expect(pump.valves.pads[0].primed).toBe(true);
  expect(game.player.x).toBeCloseTo(-8.5);
  expect(game.player.hp).toBe(hp);
});

test('held return displaces grounded bots once, including late entrants, without stun', () => {
  const { pump, game, run, seat } = fixture(VALVES[2]);
  const bot = seat('clerk', 8, 0.5);
  const heavy = seat('dozer', 9.5, -0.5);
  const drone = seat('drone', 9, 1.5);
  const late = seat('clerk', 11.5, 2);
  const outside = seat('clerk', 12.5, 0.5);
  const stun = bot.stun;
  run(133);
  expect(pump.valves.pads[2].spent).toBe(true);
  expect(pump.returnFront).toBe(0);
  run(1);
  expect(pump.returnFront).toBeGreaterThan(0);
  expect(bot.x).toBe(8);
  run(1);
  expect(bot.x).toBeCloseTo(10);
  expect(heavy.x).toBeCloseTo(10);
  expect(late.x).toBe(11.5);
  late.z = 1.5;
  run(9);
  expect(bot.x).toBeCloseTo(10);
  expect(bot.stun).toBe(stun);
  expect(late.x).toBeCloseTo(13.5);
  expect(drone.x).toBe(9);
  expect(outside.x).toBe(12.5);
  expect(game.player.x).toBe(6.5);
  expect(pump.valves.pads[2].charge).toBe(0);
  pump.reset();
  expect(pump.valves.pads[2].spent).toBe(false);
  expect(pump.returned).toBeUndefined();
});

test('baffle clips tracking, lock and discharge without blocking movement or shots', () => {
  const { game, pump, run } = fixture(SPILLWAY.start);
  for (const ticks of [72, 60, 12]) {
    run(ticks);
    expect(pump.ray?.length).toBe(5.5);
    expect(pump.ray?.candidate).toBeUndefined();
    expect(game.player.z).toBe(8.5);
  }
  for (const z of [5.5, 6.5, 7.5, 8.5, 9.5, 10.5]) {
    const cell = cellAt(0.5, z);
    expect(game.map.tiles[cell].reserved).toBe(true);
    expect(game.shotBlocked(cell)).toBe(false);
  }
  expect(game.blocked(cellAt(HEADER.x, HEADER.z))).toBe(true);
});

test('new pressure strength applies to the next cycle, not an announced discharge', () => {
  const { game, run } = fixture({ x: 8.5, z: 0.5 });
  run(72);
  game.rules = applyEdits(game.rules, [{ kind: 'number', key: 'hazard.spillway.mechPush', value: 2 }]);
  run(61);
  expect(game.player.x).toBe(8.5);
  run(2);
  expect(game.player.x).toBeCloseTo(9.5);
  run(481);
  expect(game.player.x).toBeCloseTo(11.5);
});

test('scheduled danger follows the front before and during discharge', () => {
  const { pump, run, game } = fixture({ x: 8.5, z: 0.5 });
  run(132);
  const locked = pump.forecast(game, 0);
  expect(locked.unsafe!(8.5, 0.5, 0, 1)).toBe(false);
  expect(locked.unsafe!(8.5, 0.5, 0, 3)).toBe(true);
  run(2);
  const live = pump.forecast(game, 0);
  expect(live.unsafe!(8.5, 0.5, 0, 0)).toBe(false);
  expect(live.unsafe!(8.5, 0.5, 0, 1)).toBe(true);
  run(1);
  expect(pump.forecast(game, 0).unsafe!(8.5, 0.5, 0, 0)).toBe(false);
});

test('a light hull cannot be pushed farther than the configured return displacement', () => {
  const { game, run, seat } = fixture(VALVES[2]);
  game.rules = applyEdits(game.rules, [{ kind: 'number', key: 'enemy.clerk.mass', value: 0.01 }]);
  const bot = seat('clerk', 8, 0.5);
  run(144);
  expect(bot.x).toBeCloseTo(8 + game.rules.hazard.spillway.botPush);
});
