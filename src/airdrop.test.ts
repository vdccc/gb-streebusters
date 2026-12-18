import { expect, test } from 'bun:test';
import { DROP_COUNT, DROP_WARNING } from './airdrop';
import { MAX_ENEMIES, UNITS } from './content';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { berthFor } from './landing';
import { cellAt, distance } from './world';

const idle = { x: 0, z: 0, aim: { x: 1, z: 0 }, spray: false, burst: false, pulse: false };

function encounter(wave = 2) {
  const game = new Game(true, 21, false);
  game.wave = wave;
  const fight = new Fight(game);
  // Keep the invasion open, but delay the boat beyond this airborne fixture.
  fight.begin(11);
  fight.landings.clear();
  fight.landings.schedule(berthFor(21, 'south'), [{ kind: 'clerk', escort: false }], 60);
  return { game, fight };
}

function advance(fight: Fight, until: () => boolean, seconds: number) {
  for (let n = 0; n < Math.ceil(seconds / STEP) && !until(); n++) fight.step(STEP, idle);
  return until();
}

test('flyover locks to the player, then five light machines land at that spot', () => {
  const { game, fight } = encounter();
  expect(advance(fight, () => fight.airdrops.length > 0, 5)).toBe(true);
  const mark = fight.airdrops[0];
  const center = { x: game.player.x, z: game.player.z };
  expect(game.events.filter((e) => e.kind === 'flyover')).toEqual([
    { kind: 'flyover', at: center, strength: DROP_WARNING },
  ]);
  expect(mark).toMatchObject({ ...center, duration: DROP_WARNING });
  expect(mark.sites).toHaveLength(DROP_COUNT);
  const health = game.player.hp;
  // Dodge onto one forecast site, forcing that bot to adjust without stealing another's site.
  const occupied = mark.sites.find((p) => distance(p, center) > 1.35)!;
  Object.assign(game.player, occupied);
  advance(fight, () => mark.remaining <= 0.1, DROP_WARNING);
  expect(fight.enemies).toHaveLength(0);
  expect(mark).toMatchObject(center);
  const lots = game.map.objectives.map((o) => o.hp);
  expect(advance(fight, () => fight.airdrops.length === 0, 0.2)).toBe(true);
  expect(game.events.filter((e) => e.kind === 'airdrop').map((e) => e.at)).toEqual([center]);
  expect(game.player.hp).toBe(health);
  expect(game.map.objectives.map((o) => o.hp)).toEqual(lots);
  expect(fight.enemies).toHaveLength(DROP_COUNT);
  for (const [i, bot] of fight.enemies.entries()) {
    expect(bot.airdropped && bot.escort).toBe(true);
    expect(bot.capacity).toBeLessThan(UNITS.courier.hp);
    expect(game.blocked(cellAt(bot.x, bot.z))).toBe(false);
    expect(distance(bot, game.player)).toBeGreaterThan(0.7);
    for (const other of fight.enemies.slice(i + 1)) expect(distance(bot, other)).toBeGreaterThan(0.68);
    if (mark.sites[i] !== occupied) expect(distance(bot, mark.sites[i])).toBeLessThan(0.2);
  }
});

test('the first shift is quiet and a new wave clears any warning and reservation', () => {
  const { game, fight } = encounter(1);
  expect(advance(fight, () => fight.airdrops.length > 0, 12)).toBe(false);
  game.wave = 2;
  fight.begin(11);
  expect(advance(fight, () => fight.airdrops.length > 0, 5)).toBe(true);
  fight.clear();
  expect(advance(fight, () => fight.enemies.length > 0 || fight.airdrops.length > 0, 14)).toBe(false);
  expect(game.events.find((e) => e.kind === 'airdrop')).toBeUndefined();
});

test('capacity pressure postpones a dispatch; landing craft cannot consume the five reserved seats', () => {
  const game = new Game(true, 21, false);
  const fight = new Fight(game);
  game.wave = 2;
  fight.begin(11);
  expect(advance(fight, () => fight.enemies.length > 0, 2)).toBe(true);
  const template = fight.enemies[0];
  // Park immobile units away from both the player and ramp aprons.
  fight.enemies.length = 0;
  for (let i = 0; i < MAX_ENEMIES - 4; i++) {
    fight.enemies.push({ ...template, id: -i - 1, x: -9.5, z: -9.5, windup: 1000 });
  }
  expect(advance(fight, () => fight.airdrops.length > 0, 4)).toBe(false);
  // Hold the ramps, free five seats, then reopen the ramps during the warning.
  const entrances = game.map.tiles.filter((t) =>
    fight.landings.vessels.some((v) => distance(t, v.berth.apron) <= 1),
  );
  for (const tile of entrances) tile.solid = true;
  fight.enemies.length = MAX_ENEMIES - DROP_COUNT;
  expect(advance(fight, () => fight.airdrops.length > 0, 1)).toBe(true);
  for (const tile of entrances) tile.solid = false;
  while (fight.airdrops.length) {
    fight.step(STEP, idle);
    if (fight.airdrops.length) expect(fight.enemies.length).toBe(MAX_ENEMIES - DROP_COUNT);
  }
  expect(fight.enemies).toHaveLength(MAX_ENEMIES);
  expect(fight.enemies.filter((e) => e.airdropped)).toHaveLength(DROP_COUNT);
});

test('an impassable landing zone never produces a marker or a partial pack', () => {
  const { game, fight } = encounter();
  const center = cellAt(game.player.x, game.player.z);
  for (const tile of game.map.tiles) {
    if (distance(tile, game.player) < 5 && cellAt(tile.x, tile.z) !== center) tile.solid = true;
  }
  expect(advance(fight, () => fight.airdrops.length > 0, 6)).toBe(false);
  expect(fight.enemies).toHaveLength(0);
});

test('standing under the bullseye costs health but does not damage an objective', () => {
  const { game, fight } = encounter();
  const h = game.player.hp;
  const lots = game.map.objectives.map((o) => o.hp);
  expect(advance(fight, () => game.events.some((e) => e.kind === 'airdrop'), 6)).toBe(true);
  expect(game.player.hp).toBe(h - 7);
  expect(game.map.objectives.map((o) => o.hp)).toEqual(lots);
  expect(fight.enemies.every((bot) => distance(bot, game.player) > 0.7)).toBe(true);
});

test('public view exposes the warning and losing the shift cancels it immediately', () => {
  const game = new Game(true, 21, false);
  game.wave = 2;
  game.skip();
  for (let i = 0; i < 5 / STEP && !game.airdrops.length; i++) game.step(STEP, idle);
  expect(game.airdrops).toHaveLength(1);
  game.player.hp = 0;
  game.step(STEP, idle);
  expect(game.phase).toBe('defeat');
  expect(game.airdrops).toHaveLength(0);
});

test('a surviving airborne pack cannot call another after the ships and ground forces are gone', () => {
  const { fight } = encounter();
  expect(advance(fight, () => fight.enemies.length === DROP_COUNT, 6)).toBe(true);
  fight.landings.clear();
  for (const unit of fight.enemies) unit.windup = 100;
  expect(advance(fight, () => fight.airdrops.length > 0, 12)).toBe(false);
  expect(fight.enemies).toHaveLength(DROP_COUNT);
});
