import { expect, test } from 'bun:test';
import { berthFor } from './landing';
import { districtRadius } from './island';
import { IMPACTS } from './content';
import { BURST_SECONDS, Fight } from './fight';
import { Game, STEP } from './game';
import type { BuildKind, EnemyKind, Input, Point } from './model';
import { cellAt, distance, NO_CELL } from './world';

const idle: Input = {
  x: 0,
  z: 0,
  aim: { x: 0.5, z: 1.5 },
  spray: false,
  refill: false,
  burst: false,
  pulse: false,
};
const squareFront = { x: 0.5, z: 3.5 };
const farShore = { x: 0.5, z: 18.5 };
const burst = { ...idle, burst: true };

function tick(fight: Fight, seconds: number, input = idle) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) fight.step(STEP, input);
}

function advanceUntil(fight: Fight, ready: () => boolean, seconds = 4) {
  for (let i = 0; i < seconds / STEP && !ready(); i++) fight.step(STEP, idle);
  expect(ready()).toBe(true);
}

function encounter(kind: EnemyKind, at = squareFront) {
  const game = new Game(true, 1);
  const fight = new Fight(game);
  fight.begin(11, kind);
  advanceUntil(fight, () => fight.enemies.length > 0);
  const [unit] = fight.enemies;
  fight.clear();
  Object.assign(unit, at, { waypoint: NO_CELL });
  fight.enemies.push(unit);
  return { game, fight, unit };
}

function place(game: Game, kind: BuildKind, at: Point) {
  game.select(kind);
  expect(game.place(at)).toBe(true);
}

test('a blocked fleet holds its boss aboard until a legal ramp opens', () => {
  const game = new Game(true, 1);
  const fight = new Fight(game);
  const east = berthFor(districtRadius('croatia'), 'east');
  const south = berthFor(districtRadius('croatia'), 'south');
  const west = berthFor(districtRadius('croatia'), 'west');
  const entrances = game.map.tiles.filter(
    (t) => distance(t, east.apron) <= 1 || distance(t, south.apron) <= 1 || distance(t, west.apron) <= 1,
  );
  for (const tile of entrances) tile.solid = true;
  fight.begin(11, 'permit');
  tick(fight, 4);
  expect(fight.enemies).toEqual([]);
  expect(fight.landings.vessels).toHaveLength(3);
  for (const tile of entrances) if (distance(tile, south.apron) <= 1) tile.solid = false;
  advanceUntil(fight, () => fight.enemies.length > 0);
  expect(fight.enemies[0].kind).toBe('permit');
  expect(fight.enemies[0].landed).toBe(true);
  expect(distance(fight.enemies[0], south.apron)).toBeLessThan(3.3);
});

test('sludge favors a dirty downhill branch and still reaches a property', () => {
  const start = { x: 3.5, z: 5.5 };
  const { game, fight, unit } = encounter('sludge', start);
  Object.assign(game.player, farShore);
  const startIndex = cellAt(start.x, start.z);
  const ordinaryStep = game.navigation.next(startIndex);
  const westStep = cellAt(2.5, 5.5);
  const dirtyStep = ordinaryStep === westStep ? cellAt(3.5, 4.5) : westStep;
  game.map.tiles[dirtyStep].dirt = 0.95;

  advanceUntil(fight, () => cellAt(unit.x, unit.z) !== startIndex);
  expect(cellAt(unit.x, unit.z)).toBe(dirtyStep);
  const square = game.map.objectives[2];
  advanceUntil(fight, () => square.hp < square.capacity);
});

test('a clerk files the final claim instead of converting the lot into construction', () => {
  const { game, fight, unit } = encounter('clerk');
  Object.assign(game.player, farShore);
  const square = game.map.objectives[2];
  square.hp = 10;
  advanceUntil(fight, () => unit.windup > 0);
  expect(square.hp).toBe(10);
  tick(fight, 0.7);

  expect(square.hp).toBe(0);
  expect(square.construction).not.toBe(true);
  expect(game.map.tiles[cellAt(squareFront.x, squareFront.z)].claimed).toBe(true);
});

test('a drone crosses solid ground without a trail and drops sludge at its original aim point', () => {
  // From here the direct approach to the west property passes over a building.
  const start = { x: -8.5, z: -10.5 };
  const { game, fight, unit } = encounter('drone', start);
  const roofIndex = cellAt(-8.5, -9.5);
  const roof = game.map.tiles[roofIndex];
  expect(roof.solid).toBe(true);

  advanceUntil(fight, () => cellAt(unit.x, unit.z) === roofIndex);
  advanceUntil(fight, () => unit.x > roof.x + 1);
  expect(unit.impact).toBeUndefined();
  expect(game.map.tiles[cellAt(start.x, start.z)].dirt).toBe(0);
  expect(roof.dirt).toBe(0);

  const mark = { x: -6.5, z: -6.5 };
  Object.assign(game.player, mark);
  advanceUntil(fight, () => unit.impact !== undefined);
  expect(unit.impact).toEqual(mark);
  const markedTile = game.map.tiles[cellAt(mark.x, mark.z)];
  expect(markedTile.dirt).toBe(0);

  const health = game.player.hp;
  Object.assign(game.player, { x: -2.5, z: -6.5 });
  tick(fight, IMPACTS.drone!.windup - STEP);
  expect(unit.impact).toEqual(mark);
  expect(markedTile.dirt).toBe(0);

  tick(fight, 2 * STEP);
  expect(game.player.hp).toBe(health);
  expect(markedTile.dirt).toBeGreaterThan(0.7);
  expect(game.events.find((event) => event.kind === 'sludge')?.at).toEqual(mark);
});

test('a developer bypasses a healthy square and converts a damaged property permanently', () => {
  const { game, fight, unit } = encounter('developer');
  game.wave = 6; // Its player volley must not replace condemnation outside hunt range.
  Object.assign(game.player, farShore);
  const [west, , square] = game.map.objectives;
  west.hp = west.capacity * 0.5;
  advanceUntil(fight, () => unit.impact !== undefined, 10);
  expect(unit.impact).toEqual({ x: west.x, z: west.z });
  expect(west.hp).toBeGreaterThan(0);
  tick(fight, IMPACTS.developer!.windup + STEP);

  expect(square.hp).toBe(square.capacity);
  expect(west.hp).toBe(0);
  expect(west.construction).toBe(true);
  const frontage = cellAt(west.x, west.z + 2);
  fight.clear();
  game.clean(frontage, 1);
  expect(game.map.tiles[frontage]).toMatchObject({ ground: 'construction', claimed: true });
});

test('an inspector suspends a sprinkler after warning but leaves the public water supply alone', () => {
  const { game, fight, unit } = encounter('inspector', { x: 5.5, z: 0.5 });
  Object.assign(game.player, farShore);
  place(game, 'sprinkler', { x: 3.5, z: 3.5 });
  place(game, 'barrier', { x: 6.5, z: 0.5 });
  advanceUntil(fight, () => unit.windup > 0);
  expect(game.deployables.some((item) => item.kind === 'sprinkler')).toBe(true);
  tick(fight, 1);

  expect(game.deployables.map((item) => item.kind)).toEqual(['barrier']);
  expect(game.map.taps.every((tap) => tap.active)).toBe(true);
});

test('a dozer knocks down a planter but its first strikes leave a reinforced barrier standing', () => {
  const site = { x: 6.5, z: 0.5 };
  const cell = cellAt(site.x, site.z);
  const approach = { x: 5.5, z: 0.5 };
  const soft = encounter('dozer', approach);
  const steel = encounter('dozer', approach);
  const bait = { x: 8.5, z: 0.5 };
  for (const { game } of [soft, steel]) Object.assign(game.player, bait);
  place(soft.game, 'planter', site);
  place(steel.game, 'barrier', site);
  const barrier = steel.game.obstacle(cell)!;
  tick(soft.fight, 2);
  tick(steel.fight, 2);
  expect(soft.game.blocked(cell)).toBe(false);
  expect(steel.game.blocked(cell)).toBe(true);
  expect(barrier.hp).toBeLessThan(barrier.capacity);
  expect(barrier.hp).toBeGreaterThan(barrier.capacity * 0.7);
  const stoppedAt = { x: soft.unit.x, z: soft.unit.z };
  tick(soft.fight, 1);
  expect(distance(soft.unit, stoppedAt)).toBeGreaterThan(0.5);
  tick(steel.fight, 3);
  expect(steel.game.blocked(cell)).toBe(true);
});

test('a breach windup cannot strike through a solid corner', () => {
  const { game, fight, unit } = encounter('clerk', { x: -12.5, z: -1.5 });
  const prop = game.scenery.propAt(cellAt(-11.5, -2.5))!;
  Object.assign(game.player, { x: -10.5, z: -3.5 });
  advanceUntil(fight, () => unit.target?.type === 'prop');
  // Block the attack after it commits and hold the clerk in place.
  for (const at of [
    [-12.5, -2.5],
    [-11.5, -1.5],
    [-13.5, -1.5],
    [-12.5, -0.5],
  ])
    game.map.tiles[cellAt(at[0], at[1])].solid = true;
  tick(fight, 2);
  expect(prop.hp).toBe(prop.capacity);
});

test('replication waits until the player has room and cannot replenish forever', () => {
  const { game, fight, unit } = encounter('replicator');
  game.map.objectives[2].hp = 10_000;
  tick(fight, 6);
  expect(fight.enemies.map((enemy) => enemy.kind)).toEqual(['replicator']);

  Object.assign(game.player, farShore);
  const offspring = new Set<number>();
  for (let i = 0; i < 27 / STEP; i++) {
    fight.step(STEP, idle);
    for (const enemy of fight.enemies) {
      if (enemy.kind !== 'clerk') continue;
      expect(game.blocked(cellAt(enemy.x, enemy.z))).toBe(false);
      expect(distance(enemy, unit)).toBeGreaterThan(1);
      expect(distance(enemy, game.player)).toBeGreaterThan(4.3);
      offspring.add(enemy.id);
      enemy.hp = 0;
    }
  }
  expect(offspring.size).toBe(3);
});

test('Counterjet alone will not stop a fresh filing, but follow-up damage interrupts it', () => {
  const { game, fight, unit } = encounter('permit');
  Object.assign(game.player, { x: 0.5, z: 5.5, aim: squareFront });
  advanceUntil(fight, () => unit.impact !== undefined);

  tick(fight, BURST_SECONDS, burst);
  tick(fight, STEP, { ...idle, releaseBurst: true });
  expect(unit.impact).toBeDefined();
  tick(fight, STEP, { ...idle, pulse: true });
  expect(unit.impact).toBeUndefined();
  const hp = game.player.hp;
  tick(fight, IMPACTS.permit!.windup);
  expect(game.player.hp).toBe(hp);
  expect(game.map.objectives[2].hp).toBe(game.map.objectives[2].capacity);
});

test('the Property Fund buyout can be baited away from objectives', () => {
  const { game, fight, unit } = encounter('fund');
  const mark = { x: -3.5, z: 4.5 };
  Object.assign(game.player, mark);
  advanceUntil(fight, () => unit.impact !== undefined);
  expect(unit.impact).toEqual(mark);

  const health = game.player.hp;
  Object.assign(game.player, { x: 0.5, z: 5.5 });
  tick(fight, IMPACTS.fund!.windup + STEP);
  expect(game.player.hp).toBe(health);
  expect(game.map.tiles[cellAt(mark.x, mark.z)].claimed).toBe(true);
  expect(game.map.objectives.every((objective) => objective.hp === objective.capacity)).toBe(true);
});

test('the Housing Market exposes a vulnerable core while recovering from its stamp', () => {
  const { game, fight, unit } = encounter('market');
  Object.assign(game.player, { x: 0.5, z: 6.5, aim: squareFront });
  advanceUntil(fight, () => unit.impact !== undefined);
  const startingHp = unit.hp;
  tick(fight, BURST_SECONDS, burst);
  const contact = { x: unit.x, z: unit.z };
  tick(fight, STEP, { ...idle, releaseBurst: true });
  const armoredHit = startingHp - unit.hp;
  expect(armoredHit).toBeGreaterThan(0);

  advanceUntil(fight, () => unit.open === true);
  const beforeCounter = unit.hp;
  tick(fight, BURST_SECONDS, burst);
  // Compare the same range: Counterjet now falls off, and the armored shot pushed it.
  expect(unit.open).toBeTrue();
  Object.assign(unit, contact);
  tick(fight, STEP, { ...idle, releaseBurst: true });
  expect(beforeCounter - unit.hp).toBeCloseTo(armoredHit / 0.45);
});

test('Prompt Injection adds a timed sprinkler pulse instead of just improving steady cleaning', () => {
  const game = new Game(true, 1);
  const fight = new Fight(game);
  game.levels.sprinkler = 1;
  const site = { x: 3.5, z: 3.5 };
  place(game, 'sprinkler', site);
  tick(fight, 8.8);
  expect(game.events.some((event) => event.kind === 'pulse')).toBe(false);

  const tile = game.map.tiles[cellAt(site.x, site.z)];
  tile.dirt = 1;
  tick(fight, 0.45);
  expect(game.events.find((event) => event.kind === 'pulse')?.at).toEqual(site);
  expect(tile.dirt).toBeLessThan(0.5);
});

test('clustered sprinklers split supply pressure and their damage does not stack', () => {
  function damage(overlap: boolean) {
    const { game, fight, unit } = encounter('clerk', { x: 4.5, z: 3.5 });
    Object.assign(game.player, { x: 4.5, z: 4.5 });
    place(game, 'sprinkler', { x: 3.5, z: 3.5 });
    if (overlap) {
      game.select('sprinkler'); // clear selection before helper selects it again
      place(game, 'sprinkler', { x: 4.5, z: 2.5 });
    }
    tick(fight, 0.9);
    expect(game.player.hp).toBeLessThan(100);
    expect(game.deployables.every((item) => item.hp === item.capacity)).toBe(true);
    return unit.capacity - unit.hp;
  }
  const solo = damage(false);
  expect(solo).toBeGreaterThan(4);
  expect(solo).toBeLessThan(7);
  expect(damage(true)).toBeCloseTo(solo * 0.75);
});

test('sprinklers spray over low planters without making them passable or clearing other cover', () => {
  function damage(cover: 'open' | 'planter' | 'barrier' | 'wall') {
    const site = { x: 2.5, z: 3.5 };
    const middle = { x: 3.5, z: 3.5 };
    const { game, fight, unit } = encounter('clerk', { x: 4.5, z: 3.5 });
    const index = cellAt(middle.x, middle.z);
    place(game, 'sprinkler', site);
    if (cover === 'wall') game.map.tiles[index].solid = true;
    if (cover === 'planter' || cover === 'barrier') place(game, cover, middle);
    expect(game.blocked(index)).toBe(cover !== 'open');
    expect(fight['clearLane'](site, unit, 2)).toBe(cover === 'open');
    unit.stun = 1;
    const HP = unit.hp;
    tick(fight, 0.6);
    return HP - unit.hp;
  }
  const open = damage('open');
  expect(open).toBeGreaterThan(0);
  expect(damage('planter')).toBeCloseTo(open);
  expect(damage('barrier')).toBe(0);
  expect(damage('wall')).toBe(0);
});

test('ordinary clankers can dismantle an unattended sprinkler and resume the siege', () => {
  const site = { x: 3.5, z: 3.5 };
  const { game, fight, unit } = encounter('clerk', { x: 3.5, z: 5.15 });
  Object.assign(game.player, farShore);
  place(game, 'sprinkler', site);
  const [head] = game.deployables;
  const square = game.map.objectives[2];
  advanceUntil(fight, () => head.hp < head.capacity, 3.5);
  expect(square.hp).toBe(square.capacity);
  advanceUntil(fight, () => !game.deployables.includes(head), 5);
  expect(unit.hp).toBeGreaterThan(0);
  advanceUntil(fight, () => square.hp < square.capacity);
});

test('courier leaves a healthy property to chase a moving player, with a dodgeable windup', () => {
  const { game, fight, unit } = encounter('courier');
  Object.assign(game.player, { x: 5.5, z: 5.5 });
  const start = distance(game.player, unit);
  tick(fight, 0.6);
  expect(distance(game.player, unit)).toBeLessThan(start - 0.6);
  const mark = { x: 3.5, z: 5.5 };
  Object.assign(game.player, mark);
  advanceUntil(fight, () => unit.target?.type === 'player', 6);
  const hp = game.player.hp;
  expect(unit.windup).toBeGreaterThan(0.4);
  Object.assign(game.player, { x: -3.5, z: 4.5 });
  tick(fight, 0.7);
  expect(game.player.hp).toBe(hp);
  expect(game.map.objectives.every((o) => o.hp === o.capacity)).toBe(true);
});

test('first-wave escort packs add bodies, not armor, and roll reproducible factory finishes', () => {
  function manifest(seed: number) {
    const game = new Game(false, seed);
    const fight = new Fight(game);
    fight.begin(50);
    const arrivals: { kind: EnemyKind; hp: number; livery: number }[] = [];
    for (let t = 0; t < 50 / STEP; t++) {
      fight.step(STEP, idle);
      for (const e of fight.enemies) {
        arrivals.push({ kind: e.kind, hp: e.capacity, livery: e.livery });
        e.hp = 0;
      }
    }
    return arrivals;
  }
  const first = manifest(17);
  expect(first).toHaveLength(140); // 35 legacy dispatches now arrive as four-packs
  expect(first.filter((e) => e.kind === 'courier').length).toBeGreaterThan(1);
  expect(first.filter((e) => e.kind === 'courier').every((e) => e.hp <= 18)).toBe(true);
  expect(new Set(first.map((e) => e.livery)).size).toBeGreaterThan(8);
  expect(manifest(17)).toEqual(first);
  expect(manifest(542)).not.toEqual(first);
});

test('courier follows open streets around an intervening solid building', () => {
  const { game, fight, unit } = encounter('courier', { x: -9.5, z: -11.5 });
  Object.assign(game.player, { x: -9.5, z: -6.5 });
  expect(game.blocked(cellAt(-9.5, -8.5))).toBe(true);
  for (let t = 0; t < 8 / STEP && unit.target?.type !== 'player'; t++) {
    fight.step(STEP, idle);
    expect(game.blocked(cellAt(unit.x, unit.z))).toBe(false);
  }
  expect(unit.target?.type).toBe('player');
});

test.each([
  ['clerk', 'player'],
  ['sludge', 'player'],
  ['courier', 'player'],
  ['inspector', 'player'],
  ['dozer', 'player'],
  ['developer', 'player'],
  ['replicator', 'player'],
  ['drone', 'area'],
  ['permit', 'player'],
  ['fund', 'player'],
  ['market', 'player'],
] as const)('%s attacks the nearby player even beside a valid building', (kind, target) => {
  const { game, fight, unit } = encounter(kind);
  Object.assign(game.player, { x: 0.5, z: 4.65 });
  advanceUntil(fight, () => unit.target !== null);
  expect(unit.target?.type).toBe(target);
  tick(fight, 2.6);
  expect(game.player.hp).toBeLessThan(100);
  expect(game.map.objectives.every((objective) => objective.hp === objective.capacity)).toBe(true);
});

test('getting close cancels a siege windup; falling far behind it restores the property target', () => {
  const { game, fight, unit } = encounter('clerk');
  const square = game.map.objectives[2];
  Object.assign(game.player, farShore);
  advanceUntil(fight, () => unit.target?.type === 'property');
  Object.assign(game.player, { x: 0.5, z: 4.25 });
  advanceUntil(fight, () => unit.target?.type === 'player');
  expect(square.hp).toBe(square.capacity);
  Object.assign(game.player, farShore);
  advanceUntil(fight, () => square.hp < square.capacity);
});

test('player-marked area attacks still miss buildings after the player glides away', () => {
  const { game, fight, unit } = encounter('market', { x: 2.5, z: 4.5 });
  const marked = { x: 0.5, z: 3.25 };
  Object.assign(game.player, marked);
  const square = game.map.objectives[2];
  expect(distance(marked, square)).toBeLessThan(IMPACTS.market!.radius);
  advanceUntil(fight, () => unit.target?.type === 'area');
  expect(unit.impact).toEqual(marked);
  Object.assign(game.player, farShore);
  tick(fight, IMPACTS.market!.windup + STEP * 2);
  expect(game.player.hp).toBe(100);
  expect(square.hp).toBe(square.capacity);
  expect(unit.open).toBe(true);
});

test('a pursuing clerk takes the street around a wall instead of hitting through it', () => {
  const { game, fight, unit } = encounter('clerk', { x: -9.5, z: -11.5 });
  Object.assign(game.player, { x: -9.5, z: -6.5 });
  expect(game.blocked(cellAt(-9.5, -8.5))).toBe(true);
  advanceUntil(fight, () => unit.target?.type === 'player', 10);
  expect(game.blocked(cellAt(unit.x, unit.z))).toBe(false);
  expect(game.map.objectives.every((objective) => objective.hp === objective.capacity)).toBe(true);
});

test('fast glides sweep through robot hitboxes, shoving and damaging once per contact window', () => {
  const { game, fight, unit } = encounter('clerk', { x: 4.5, z: 5.5 });
  const from = { x: 2.5, z: 5.5 };
  const to = { x: 6.5, z: 5.5 };
  const hp = unit.hp;
  fight.ramGlide(from, to, 5);
  expect(unit.hp).toBe(hp);
  expect(unit.wet).toBe(0);
  expect(unit.directHit).toBeUndefined();
  expect(unit.ramCooldown).toBeUndefined();
  expect(unit.vx).toBeCloseTo(5 * 0.42);
  expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(0);
  fight.ramGlide(from, to, 5);
  expect(unit.vx).toBeCloseTo(5 * 0.42); // no per-slice stacking
  fight.ramGlide(from, to, 11); // soft cooldown does not swallow a fast ram
  const damaged = unit.hp;
  expect(damaged).toBeLessThan(hp);
  expect(unit.vx).toBeGreaterThan(0);
  expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(1);
  fight.ramGlide(from, to, 11);
  expect(unit.hp).toBe(damaged);
  expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(1);
});

test('gentle glide contact respects cover and grounded targets and cannot shove while retreating', () => {
  const { game, fight, unit } = encounter('clerk', { x: 4.5, z: 5.5 });
  const from = { x: 2.5, z: 5.5 };
  const to = { x: 6.5, z: 5.5 };
  fight.ramGlide(from, from, 5);
  fight.ramGlide({ x: 4.6, z: 5.5 }, to, 5);
  expect(unit.vx).toBe(0);
  unit.kind = 'drone';
  fight.ramGlide(from, to, 5);
  expect(unit.vx).toBe(0);
  unit.kind = 'clerk';
  // A corner clips the contact ray despite both centers being outside the solid tile.
  Object.assign(unit, { x: 4.15, z: 6.15 });
  game.map.tiles[cellAt(4.5, 5.5)].solid = true;
  fight.ramGlide({ x: 3.85, z: 5.85 }, { x: 3.95, z: 5.85 }, 5);
  expect(unit.vx).toBe(0);
});

test.each(['launch', 'coast', 'walk'] as const)(
  'live %s contact is gentle while gliding and ordinary walking has no shove',
  (mode) => {
    const { unit } = encounter('clerk', { x: 0.5, z: 10 });
    const h = unit.hp;
    const game = new Game(true, 17);
    Object.assign(game.player, { x: 0.5, z: 9.5 });
    game.skip();
    if (mode === 'coast') {
      game.player.gliding = true;
      game.player.glideVelocity.z = 5;
    }
    unit.id = 1000;
    game.enemies.push(unit);
    game.step(STEP, { ...idle, glide: mode === 'launch', z: mode === 'coast' ? 0 : 1 });
    expect(unit.hp).toBe(h);
    expect(unit.wet).toBe(0);
    expect(unit.directHit).toBeUndefined();
    expect(game.events.some((event) => event.kind === 'ram')).toBe(false);
    expect(unit.vz > 0).toBe(mode !== 'walk');
  },
);

test('holding glide in a live shift can ram an approaching bot without spraying', () => {
  const { unit } = encounter('clerk', { x: 0.5, z: 15.5 });
  const game = new Game(true, 17);
  Object.assign(game.player, { x: 0.5, z: 9.5 });
  game.skip();
  unit.id = 1000;
  game.enemies.push(unit);
  for (let i = 0; i < 80 && !game.events.some((event) => event.kind === 'ram'); i++) {
    game.step(STEP, { ...idle, glide: true, z: 1 });
  }
  expect(game.events.some((event) => event.kind === 'ram')).toBe(true);
  expect(unit.hp).toBeLessThan(unit.capacity);
  expect(game.player.water).toBeLessThan(game.player.tank);
  expect(game.player.spraying).toBe(false);
});
