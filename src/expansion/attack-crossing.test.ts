import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import { applyEdits } from '../rules';
import { entries } from './attack-crossing';

const aim = { x: 0, z: 1 };
const input = { x: 0, z: 0, aim, spray: false, burst: false, pulse: false };
const origin = { x: 0.5, z: -5.5 };
function lane(kind: keyof typeof entries, depth = 6) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.phase = 'combat';
  game.scenery.restore([]);
  game.map.taps.length = 0;
  for (const tile of game.map.tiles)
    if (Math.abs(tile.x) < 6 && Math.abs(tile.z) < 9) tile.solid = false;
  const { player, combat } = game;
  player.x = origin.x;
  player.z = origin.z + depth;
  const actor = game.spawnFixture({
    id: kind,
    kind,
    variant: 'normal',
    position: origin,
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
    controller: 'fixed',
  });
  const frame = { actor, input, aim, held: false, paid: false, selected: false, rank: 0 };
  const behavior = entries[kind].behavior.create();
  const hp = player.hp;
  function through(tick: number) {
    for (; game.combatTick <= tick; game.combatTick++) behavior.intent!(combat, frame);
  }
  return { game, player, combat, actor, through, hp };
}

test('Skater follows both marked legs on pavement and hits only once', () => {
  const { actor, player, hp, game, through } = lane('A01', 8);
  through(47);
  expect(actor.z).toBe(origin.z);
  expect(game.intents[0].end.z).toBeCloseTo(origin.z + 8);
  through(77);
  expect(actor.z).toBeCloseTo(origin.z + 8);
  expect(player.hp).toBeLessThan(hp);
  const after = player.hp;
  player.hurt = 0;
  player.x -= 1.5;
  through(101);
  expect(actor.x).toBeCloseTo(origin.x - 2);
  expect(player.hp).toBe(after);
});

test('Skater cannot steer into a player crossing behind the bend or stun itself on a wall', () => {
  const { game, player, actor, hp, through } = lane('A01', 8);
  through(0);
  player.x += 1.5;
  through(77);
  player.z -= 2;
  player.x = origin.x;
  game.map.tiles[cellAt(origin.x - 1, origin.z + 8)].solid = true;
  through(101);
  expect(player.hp).toBe(hp);
  expect(actor.x).toBeGreaterThan(0);
  expect(actor.stun ?? 0).toBe(0);
});

test('Polygon tracking keeps the same warning but follows a late sidestep', () => {
  const { game, player, actor, hp, through } = lane('A01', 8);
  game.setRules(applyEdits(game.rules, [{ kind: 'number', key: 'mechanic.A01.tracking', value: 1 }]));
  through(47);
  expect(actor.z).toBe(origin.z);
  player.x += 1.5;
  through(50);
  expect(game.intents[0].end.x).toBeGreaterThan(origin.x + 1);
  through(77);
  expect(player.hp).toBeLessThan(hp);
});

test('Riveter fires at 48, 63 and 78 on one ray and leaves the sidecar open for 60 more ticks', () => {
  const { actor, game, player, through } = lane('A02');
  for (const [index, tick] of [48, 63, 78].entries()) {
    through(tick - 1);
    expect(game.threats).toHaveLength(index);
    through(tick);
    expect(game.threats[index].dx).toBeCloseTo(0);
    expect(game.threats[index].dz).toBeCloseTo(1);
    player.x += 1;
  }
  through(138);
  expect(actor.open).toBe(true);
  through(139);
  expect(actor.open).toBe(false);
  expect(game.threats).toHaveLength(3);
});

test('Riveter can follow a sidestep during the peek but never after pin one', () => {
  const { game, player, through } = lane('A02');
  through(39);
  player.x += 3;
  through(48);
  player.x -= 6;
  through(78);
  expect(game.threats).toHaveLength(3);
  for (const bolt of game.threats) expect(bolt.dx / bolt.dz).toBeCloseTo(0.5);
});

test('a protected refill route delays commitment, not an already announced strike', () => {
  const { game, through } = lane('A04');
  game.map.taps.push({ x: origin.x + 1.25, z: origin.z + 2, active: true });
  through(10);
  expect(game.intents).toHaveLength(0);
  game.map.taps.length = 0;
  through(11);
  expect(game.intents).toHaveLength(2);
});

test.each([false, true])('freight entering the locked Riveter lane absorbs the burst: %s', (car) => {
  const { game, combat, actor, player, hp, through } = lane('A02');
  through(78);
  combat.dismiss(actor);
  if (car) {
    const bounds = { minX: -2, maxX: 3, minZ: -3, maxZ: -1 };
    game.covers.push({ id: 1, kind: 'car', previous: bounds, current: bounds });
  }
  for (let i = 0; i < 60; i++) game.step(STEP, input);
  expect(player.hp < hp).toBe(!car);
  expect(game.threats).toHaveLength(0);
});

test.each([1, 2, 3, 4])(
  'Pile Driver footprint %i hits only on its beat, never moves its chassis',
  (beat) => {
    const { game, player, actor, hp, through } = lane('A03', 2 * beat);
    const tick = 60 + 18 * (beat - 1);
    through(tick - 1);
    expect(game.intents.map((mark) => mark.duration)).toEqual([60, 78, 96, 114]);
    expect(player.hp).toBe(hp);
    through(tick);
    expect(player.hp).toBeLessThan(hp);
    const after = player.hp;
    player.hurt = 0;
    player.z += 2;
    through(114);
    expect(player.hp).toBe(after);
    expect(actor.z).toBe(origin.z);
  },
);

test('crossing behind a spent beat is safe; new cover cancels the rest of the line', () => {
  const { player, hp, game, through } = lane('A03');
  through(0);
  player.x += 2;
  through(60);
  player.x = origin.x;
  player.z = origin.z + 2;
  through(77);
  game.map.tiles[cellAt(origin.x, origin.z + 3)].solid = true;
  through(78);
  player.z = origin.z + 6;
  through(114);
  expect(player.hp).toBe(hp);
  expect(game.intents[3].remaining).toBe(0);
});

test.each([-1.25, 0, 1.25])('Stapler leaves the middle clear, lateral offset %f', (side) => {
  const { player, hp, through } = lane('A04', 4);
  through(0);
  player.x += side;
  through(53);
  expect(player.hp).toBe(hp);
  through(54);
  expect(player.hp < hp).toBe(side !== 0);
});

test.each([false, true])('Cable Car hurts only with trailing links, severed reel: %s', (sever) => {
  const { player, hp, actor, combat, through } = lane('A05', 4);
  through(47);
  expect(actor.z).toBeCloseTo(player.z);
  expect(player.hp).toBe(hp);
  if (sever) combat.hit(combat.devices[0], 6, 'W01');
  for (const back of [1, 2]) {
    player.z = origin.z + 4 - back;
    player.hurt = 0;
    through(47 + back);
    expect(player.hp).toBeCloseTo(
      hp - (sever ? 0 : (back * combat.rules.enemy.A05.hit * (1 + combat.game.pressure * 0.07)) / 2),
    );
  }
  const after = player.hp;
  player.hurt = 0;
  through(119);
  expect(player.hp).toBe(after);
  through(120);
  expect(combat.devices[0].remaining).toBe(0);
});
