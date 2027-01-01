import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import type { Enemy } from '../model';
import { entries } from './attack-position';

const input = { x: 0, z: 0, aim: { x: 0.5, z: 0.5 }, spray: false, pulse: false, burst: false };
function encounter(kind: keyof typeof entries) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.phase = 'combat';
  game.scenery.restore([]);
  game.map.taps = [];
  for (const tile of game.map.tiles) tile.solid = false;
  Object.assign(game.player, { x: 0.5, z: 4.5, hp: 100 });
  const actor: Enemy = {
    kind,
    id: 70,
    x: 0.5,
    z: 0.5,
    hp: 30,
    capacity: 30,
    livery: 0,
    facing: 0,
    wet: 0,
    windup: 0,
  };
  const frame = {
    input,
    actor,
    aim: { x: 0, z: -1 },
    held: false,
    selected: false,
    paid: false,
    rank: 1,
  };
  const action = entries[kind].behavior.create();
  function until(tick: number) {
    while (game.combatTick <= tick) {
      action.intent!(game.combat, frame);
      game.combatTick++;
    }
  }
  return { game, actor, until, player: game.player, status: game.combat.status(actor) };
}

for (const pass of [false, true])
  test(`Jack locks the stop for 60 ticks; walk past: ${pass}`, () => {
    const { game, actor, player, until, status } = encounter('A06');
    until(30);
    expect(actor.z).toBeCloseTo(2.5);
    if (pass) player.z += 2;
    until(59);
    expect(player.hp).toBe(100);
    until(60);
    expect(actor.z).toBeCloseTo(4.5);
    expect(player.hp).toBe(pass ? 100 : 100 - game.rules.enemy.A06.hit);
    expect(status.remaining).toBe(72);
    player.hurt = 0;
    player.z = 4.5;
    until(131);
    expect(status.phase).toBe('recovery');
    expect(player.hp).toBe(pass ? 100 : 100 - game.rules.enemy.A06.hit);
  });

test('Jack cannot burrow through a solid wall', () => {
  const { game, actor, player, until } = encounter('A06');
  game.map.tiles[cellAt(0.5, 2.5)].solid = true;
  until(60);
  expect(actor.z).toBe(0.5);
  expect(player.hp).toBe(100);
});

for (const response of ['stay', 'retreat', 'break', 'side'])
  test(`Tollgate: ${response} after tripping the beam`, () => {
    const { game, player, until, status } = encounter('A07');
    until(70);
    expect(status.phase).toBe('trip');
    player.z = 2.5;
    until(71);
    expect(status.remaining).toBe(48);
    if (response === 'retreat') player.z = 5;
    if (response === 'break') game.combat.devices[0].hp = 0;
    if (response === 'side') player.x = 3;
    until(118);
    expect(player.hp).toBe(100);
    until(119);
    expect(player.hp).toBe(response === 'stay' ? 100 - game.rules.enemy.A07.hit : 100);
    expect(status.phase).toBe('recovery');
  });

for (const brake of [false, true])
  test(`Surveyor meets a moving target, brake: ${brake}`, () => {
    const { game, player, until } = encounter('A08');
    player.glideVelocity.x = 3;
    until(0);
    const lock = game.intents.find((c) => c.shape === 'disk')!;
    expect(lock.x).toBeGreaterThan(0.5 + 3 * 0.7);
    player.glideVelocity.x = 0;
    until(41);
    expect(game.threats).toHaveLength(0);
    until(42);
    expect(game.threats).toHaveLength(1);
    for (let i = 1; i <= 30; i++) {
      if (!brake) player.x = 0.5 + ((42 + i) * 3) / 60;
      game.step(STEP, input);
    }
    expect(player.hp).toBe(brake ? 100 : 100 - game.rules.enemy.A08.hit);
    expect(game.threats).toHaveLength(0);
  });

for (const freight of [false, true])
  test(`Grinder reflects once at masonry, freight intervenes: ${freight}`, () => {
    const { game, player, until } = encounter('A09');
    game.map.tiles[cellAt(2.5, 2.5)].solid = true;
    until(59);
    expect(game.threats).toHaveLength(0);
    const legs = game.intents.filter((c) => c.shape === 'line');
    expect(legs).toHaveLength(2);
    expect(legs[0].end.x).toBeCloseTo(2);
    expect(legs[1].end.z).toBe(4.5);
    until(60);
    expect(game.threats[0].dx).toBeGreaterThan(0);
    const bounds = { minX: 1, maxX: 2, minZ: 3, maxZ: 3.5 };
    if (freight) game.covers.push({ id: 9, kind: 'car', previous: bounds, current: bounds });
    for (let i = 0; i < 10; i++) game.step(STEP, input);
    expect(game.threats[0].dx).toBeLessThan(0);
    for (let i = 0; i < 15; i++) game.step(STEP, input);
    expect(player.hp).toBe(freight ? 100 : 100 - game.rules.enemy.A09.hit);
    expect(game.threats).toHaveLength(0);
  });

test('Neither rail nor freight is a bank surface', () => {
  const { game, until } = encounter('A09');
  const bounds = { minX: 2, maxX: 3, minZ: 2, maxZ: 3 };
  game.covers.push({ id: 9, kind: 'car', previous: bounds, current: bounds });
  Object.assign(game.map.tiles[cellAt(2.5, 2.5)], { solid: true, shotTransparent: true });
  until(60);
  expect(game.intents).toHaveLength(0);
  expect(game.threats).toHaveLength(0);
});

test('Seed Drill retreats and the armed puck bursts only once', () => {
  const { game, player, actor, until } = encounter('A10');
  until(0);
  const puck = game.combat.devices[0];
  expect(puck.z).toBeGreaterThan(actor.z);
  expect(puck.z).toBeLessThan(1.5);
  until(11);
  expect(puck.z).toBeCloseTo(1.5);
  player.z = puck.z;
  until(53);
  expect(actor.z).toBeLessThan(0.5);
  expect(player.hp).toBe(100);
  until(54);
  expect(player.hp).toBe(100 - game.rules.enemy.A10.hit);
  player.hurt = 0;
  until(80);
  expect(player.hp).toBe(100 - game.rules.enemy.A10.hit);
  expect(puck.remaining).toBe(0);
});

test('late cover stops a thrown Seed Drill puck before it arms', () => {
  const { game, player, until } = encounter('A10');
  until(2);
  game.map.tiles[cellAt(0.5, 1.5)].solid = true;
  const puck = game.combat.devices[0];
  until(11);
  expect(puck.remaining).toBe(0);
  expect(puck.z).toBeLessThan(1);
  player.z = 1.5;
  until(54);
  expect(player.hp).toBe(100);
});

test('Shooting the puck before arming prevents contact damage', () => {
  const { game, player, until } = encounter('A10');
  until(0);
  const puck = game.combat.devices[0];
  for (let i = 0; i < 35; i++) game.step(STEP, { ...input, spray: true });
  expect(puck.hp).toBeLessThanOrEqual(0);
  player.z = puck.z;
  until(54);
  expect(player.hp).toBe(100);
});

test('Puck is inert at the exclusive 120-tick expiry and cannot mine a tap', () => {
  const { game, player, until } = encounter('A10');
  game.map.taps.push({ x: 0.5, z: 1.5, active: true });
  until(0);
  expect(game.combat.devices).toHaveLength(0);
  game.map.taps = [];
  until(174);
  player.z = game.combat.devices[0].z;
  until(175);
  expect(player.hp).toBe(100);
});

test('A tripped beam can strike an escort even after the mech withdraws', () => {
  const { game, player, until } = encounter('A07');
  const escort = game.spawnFixture({
    id: 'runner',
    kind: 'clerk',
    variant: 'escort',
    controller: 'passive',
    position: { x: 1.5, z: 3.5 },
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
    hp: 100,
  });
  until(0);
  player.z = 2;
  until(1);
  player.z = 5;
  until(49);
  expect(player.hp).toBe(100);
  expect(escort.hp).toBeLessThan(100);
});

test('Counterjet can intercept the rebounding disk', () => {
  const { game, player, until } = encounter('A09');
  game.map.tiles[cellAt(2.5, 2.5)].solid = true;
  until(60);
  for (let i = 0; i < 11; i++) game.step(STEP, input);
  const aim = { x: 2, z: 2.5 };
  game.step(STEP, { ...input, aim, burst: true });
  for (let i = 0; i < 14; i++) game.step(STEP, input);
  expect(player.hp).toBe(100);
  expect(game.threats).toHaveLength(0);
});
