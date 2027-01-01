import { expect, test } from 'bun:test';
import { Game } from '../game';
import { cellAt } from '../grid';
import type { Deployable, Enemy } from '../model';
import type { ContactEvent, Frame, Mechanic } from './behavior';
import { entries } from './gear-forks';

const aim = { x: 1, z: 0 };
const frame: Frame = {
  aim,
  held: false,
  selected: true,
  paid: false,
  rank: 1,
  input: { x: 1, z: 0, aim, spray: false, burst: false, pulse: false },
};

function street(id: keyof typeof entries) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.phase = 'combat';
  game.scenery.restore([]);
  for (const tile of game.map.tiles) {
    if (Math.abs(tile.x) < 12 && Math.abs(tile.z) < 8) tile.solid = false;
  }
  game.map.taps = [{ x: 0.5, z: 0.5, active: true }];
  game.map.objectives = [{ ...game.map.objectives[0], x: 0.5, z: -2.5 }];
  Object.assign(game.player, { x: 0.5, z: 0.5, water: 80 });
  const ctx = game.combat;
  const gear: Mechanic = entries[id].behavior.create();
  function move(x: number) {
    game.combatTick++;
    gear.preMove?.(ctx, frame);
    game.player.x = x;
    gear.postMove?.(ctx, frame);
  }
  return { game, ctx, gear, move };
}

function clerk(game: Game, x: number) {
  return game.spawnFixture({
    id: `clerk-${x}`,
    kind: 'clerk',
    variant: 'normal',
    position: { x, z: 0.5 },
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
    controller: 'passive',
    hp: 100,
  });
}

function fly(game: Game, gear: Mechanic) {
  for (let i = 0; i < 12 && game.survivors.wasps.length; i++) {
    game.combatTick++;
    gear.settle!(game.combat, frame);
  }
}

test.each(['G15', 'G16'] as const)('%s dart is stopped by late cover', (id) => {
  const { game, gear, ctx } = street(id);
  const target = clerk(game, 4);
  Object.assign(game.survivors.drone, { x: 0.5, z: 0.5 });
  gear.settle!(ctx, frame);
  expect(game.survivors.wasps).toHaveLength(1);
  game.map.tiles[cellAt(2, 0.5)].solid = true;
  fly(game, gear);
  expect(game.survivors.wasps).toHaveLength(0);
  expect(target.hp).toBe(100);
  expect(ctx.status(target).markedUntil).toBeUndefined();
});

test('Night Watch guards the original XP frontage, ignores other salvage and returns to orbit after 300 ticks', () => {
  const { game, ctx, gear } = street('G15');
  const near = clerk(game, 2.5);
  const remote = clerk(game, 9.5);
  game.player.x = 8.5;
  const kit = game.survivors;
  kit.rank.rotor = 3;
  kit.drone.x = game.player.x;
  kit.drone.z = game.player.z;
  const xp = { kind: 'xp', x: 0.5, z: 0.5, id: 1, value: 1, pulling: true } as const;
  gear.preMove!(ctx, frame);
  gear.pickup!(ctx, { ...xp, kind: 'cache' });
  gear.pickup!(ctx, { ...xp, x: 6.5 });
  gear.settle!(ctx, frame);
  expect(remote.hp).toBe(100);
  fly(game, gear);
  expect(near.hp).toBe(100);
  expect(remote.hp).toBe(92);

  game.combatTick = 99;
  gear.pickup!(ctx, xp);
  gear.settle!(ctx, frame);
  expect(near.hp).toBe(100);
  fly(game, gear);
  expect(near.hp).toBe(92);
  expect(remote.hp).toBe(92);
  game.combatTick = 398;
  gear.pickup!(ctx, { ...xp, z: -0.5 });
  gear.settle!(ctx, frame);
  expect(kit.drone).toEqual({ x: 0.5, z: 0.5 });
  game.combatTick = 399;
  kit.tick(1 / 60, game.player, ctx.units, (unit, amount) => ctx.hit(unit, amount, 'G15'));
  gear.settle!(ctx, frame);
  expect(kit.drone.x).toBeGreaterThan(7);
});

function hose(target: Enemy): ContactEvent {
  return {
    target,
    damage: 2,
    push: 0,
    secondary: false,
    direct: true,
    source: 'needle',
    from: { x: 0.5, z: 0.5 },
    paidSlot: 0,
  };
}

test('Spotter deals no volley damage and boosts one paid direct contact, including slot zero', () => {
  const { game, ctx, gear } = street('G16');
  const target = clerk(game, 2.5);
  const other = clerk(game, 3.5);
  gear.preMove!(ctx, frame);
  gear.settle!(ctx, frame);
  expect(ctx.status(target).markedUntil).toBeUndefined();
  fly(game, gear);
  expect(target.hp).toBe(100);
  const hit = hose(target);
  for (const miss of [
    hose(other),
    { ...hit, secondary: true },
    { ...hit, direct: false },
    { ...hit, paidSlot: undefined },
  ]) {
    gear.impact!(ctx, miss);
    expect(miss.damage).toBe(2);
  }
  gear.impact!(ctx, hit);
  gear.impact!(ctx, hit);
  expect(hit.damage).toBe(16);
});

test('Spotter replaces the previous target and charges no bonus at the expiry boundary', () => {
  const { game, ctx, gear } = street('G16');
  const first = clerk(game, 1.5);
  const second = clerk(game, 3.5);
  gear.settle!(ctx, frame);
  fly(game, gear);
  expect(ctx.status(first).markedUntil).toBeGreaterThan(game.combatTick);
  game.combatTick = 99;
  game.survivors.drone.x = 4.5;
  gear.settle!(ctx, frame);
  fly(game, gear);
  const old = hose(first);
  gear.impact!(ctx, old);
  expect(old.damage).toBe(2);
  expect(ctx.status(second).markedUntil).toBe(game.combatTick + 120);
  game.combatTick += 120;
  gear.preMove!(ctx, frame);
  const late = hose(second);
  gear.impact!(ctx, late);
  expect(late.damage).toBe(2);
});

test('Rolling Depot cannot be collected in motion; its deposit is paid and reclaimed once', () => {
  const { game, ctx, gear, move } = street('G17');
  gear.draw!(ctx, 40);
  move(2.5);
  expect(game.player.water).toBe(56);
  for (let i = 1; i < 50; i++) move(2.5 + i / 10);
  expect(game.player.water).toBe(56);
  move(7.5);
  expect(game.player.water).toBe(80);
  move(8.5);
  move(7.5);
  expect(game.player.water).toBe(80);
});

test('A wall stops the depot short, but not the three-tile departure condition', () => {
  const { game, ctx, gear, move } = street('G17');
  game.map.tiles[cellAt(4.5, 0.5)].solid = true;
  gear.draw!(ctx, 40);
  move(2.5);
  for (let i = 0; i < 55; i++) move(3.75);
  expect(game.player.water).toBe(56);
  game.player.z = 4.5;
  move(3.75);
  game.player.z = 0.5;
  move(3.75);
  expect(game.player.water).toBe(80);
});

function head(x: number, z = 0.5): Deployable {
  return { kind: 'sprinkler', hp: 20, capacity: 20, x, z };
}

test('Fire Main skips dead, primed and hidden heads and spends the deposit on one visible head', () => {
  const { game, ctx, gear, move } = street('G18');
  const dead = { ...head(3.5), hp: 0 };
  const primed = { ...head(2.5, 1.5), primed: true };
  const hidden = head(5.5);
  const valid = head(2.5, 4.5);
  const further = head(2.5, -4.5);
  game.deployables.push(dead, primed, hidden, further, valid);
  game.map.tiles[cellAt(4.5, 0.5)].solid = true;
  gear.draw!(ctx, 40);
  move(2.5);
  expect(valid.primed).toBe(true);
  for (const skipped of [dead, hidden, further]) expect(skipped.primed).toBeFalsy();
  move(-1.5);
  move(2.5);
  expect(game.player.water).toBe(56);
});

test('Fire Main parks the same water when there is no unprimed head in range', () => {
  const { game, ctx, gear, move } = street('G18');
  game.deployables.push(head(8.5));
  gear.draw!(ctx, 40);
  move(2.5);
  expect(game.player.water).toBe(56);
  move(5.5);
  move(2.5);
  move(2.5);
  expect(game.player.water).toBe(80);
});

for (const id of ['G17', 'G18'] as const) {
  test(`${id} requires a full visit and never takes the last water`, () => {
    const { game, ctx, gear, move } = street(id);
    const sprinkler = head(3.5);
    game.deployables.push(sprinkler);
    gear.draw!(ctx, 39);
    move(2.5);
    expect(game.player.water).toBe(80);
    move(0.5);
    gear.draw!(ctx, 40);
    game.player.water = 24;
    move(2.5);
    expect(game.player.water).toBe(24);
    expect(sprinkler.primed).toBeFalsy();
  });
}
