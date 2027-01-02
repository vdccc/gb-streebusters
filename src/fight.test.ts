import { expect, test } from 'bun:test';
import { IMPACTS } from './content';
import { Fight } from './fight';
import { Game, STEP } from './game';
import {
  CONDUCTOR_CAPACITOR_CHARGE,
  CONDUCTOR_CAPACITOR_DRAIN,
  CONDUCTOR_CAPACITOR_MAX,
} from './movement';
import type { BuildKind, EnemyKind, Input, Point } from './model';
import { applyEdits, DEFAULT_RULES } from './rules';
import { hydrogenicBurstDamage } from './expansion/water-charges';
import { cellAt, distance, NO_CELL } from './world';
import { ZAP_COOLDOWN_SECONDS, ZAP_UNSOAKED_SLOW, ZAP_UNSOAKED_SLOW_SECONDS, zapReach } from './zap';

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
  const south = game.map.berths[4];
  const entrances = game.map.berths.flatMap((berth) =>
    berth.files.map(([at]) => game.map.tiles[cellAt(at.x, at.z)]),
  );
  for (const tile of entrances) tile.solid = true;
  fight.begin(11, 'permit');
  tick(fight, 4);
  expect(fight.enemies).toEqual([]);
  expect(fight.landings.vessels).toHaveLength(2);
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
  expect(game.map.tiles[cellAt(square.x + 0.5, square.z + 1.5)].claimed).toBe(true);
});

test('a drone crosses solid ground without a trail and drops sludge at its original aim point', () => {
  // From here the direct approach to the west property passes over a building.
  const start = { x: -10.5, z: -10.5 };
  const { game, fight, unit } = encounter('drone', start);
  const roofIndex = cellAt(-10.5, -9.5);
  const roof = game.map.tiles[roofIndex];
  expect(roof.solid).toBe(true);

  advanceUntil(fight, () => cellAt(unit.x, unit.z) === roofIndex);
  advanceUntil(fight, () => unit.z > roof.z + 0.5);
  expect(unit.impact).toBeUndefined();
  expect(game.map.tiles[cellAt(start.x, start.z)].dirt).toBe(0);
  expect(roof.dirt).toBe(0);

  const mark = { x: -7.5, z: -6.5 };
  Object.assign(game.player, mark);
  advanceUntil(fight, () => unit.impact !== undefined);
  expect(unit.impact).toEqual(mark);
  const markedTile = game.map.tiles[cellAt(mark.x, mark.z)];
  expect(markedTile.dirt).toBe(0);

  const health = game.player.hp;
  Object.assign(game.player, { x: -2.5, z: -6.5 });
  advanceUntil(fight, () => fight.defenseFlights.siege.length > 0);
  const [packet] = fight.defenseFlights.siege;
  expect(packet.impact).toEqual(mark);
  expect(unit.impact).toBeUndefined();
  fight.enemies.length = 0;
  tick(fight, STEP);
  expect(packet.progress).toBeGreaterThan(0);
  expect(distance(packet, mark)).toBeLessThan(distance(packet.from, mark));
  expect(markedTile.dirt).toBe(0);

  advanceUntil(fight, () => !fight.defenseFlights.siege.length);
  expect(game.player.hp).toBe(health);
  expect(markedTile.dirt).toBeGreaterThan(0.7);
  expect(game.events.find((event) => event.kind === 'sludge')?.at).toEqual(mark);
});

test('a siege drop enters the target building but cannot pass intervening cover', () => {
  for (const blocked of [true, false]) {
    const { game, fight } = encounter('drone', { x: -7.5, z: -6.5 });
    const west = game.map.objectives[0];
    Object.assign(game.player, farShore);
    advanceUntil(fight, () => fight.defenseFlights.siege.length > 0);
    expect(west.hp).toBe(west.capacity);
    if (blocked) game.map.tiles[cellAt(-7.5, -5.5)].solid = true;
    advanceUntil(fight, () => !fight.defenseFlights.siege.length);
    expect(west.hp < west.capacity).toBe(!blocked);
  }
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

function counterjetHit(fight: Fight, unit: Fight['enemies'][number]) {
  const hp = unit.hp;
  tick(fight, STEP, { ...idle, burst: true });
  expect(unit.hp).toBe(hp);
  advanceUntil(fight, () => unit.hp < hp, 0.15);
  return hp - unit.hp;
}

test('Counterjet alone will not stop a fresh filing, but follow-up damage interrupts it', () => {
  const { game, fight, unit } = encounter('permit');
  Object.assign(game.player, { x: 0.5, z: 5.5, aim: squareFront });
  advanceUntil(fight, () => unit.impact !== undefined);

  counterjetHit(fight, unit);
  expect(unit.impact).toBeDefined();
  tick(fight, STEP, { ...idle, pulse: true });
  expect(unit.impact).toBeUndefined();
  const hp = game.player.hp;
  tick(fight, IMPACTS.permit!.windup);
  expect(game.player.hp).toBe(hp);
  expect(game.map.objectives[2].hp).toBe(game.map.objectives[2].capacity);
});

test('Pulse and Counterjet respect hull hardness while light hulls take full damage', () => {
  function hit(kind: EnemyKind, pulse: boolean) {
    const { game, fight, unit } = encounter(kind);
    Object.assign(game.player, { x: 0.5, z: 5.5, aim: squareFront });
    Object.assign(unit, { x: 0.5, z: 4.5, hp: 1000, capacity: 1000, open: true, stun: 5 });
    if (pulse) fight.step(STEP, { ...idle, pulse: true });
    else counterjetHit(fight, unit);
    return 1000 - unit.hp;
  }
  const lightJet = hit('clerk', false);
  const marketJet = hit('market', false);
  expect(lightJet).toBeGreaterThan(marketJet * 1.4);
  const lightPulse = hit('clerk', true);
  const marketPulse = hit('market', true);
  expect(lightPulse).toBeGreaterThan(marketPulse * 1.8);
});

test('splash droplets wet a hardened hull without dealing damage', () => {
  const game = new Game(true, 1);
  game.skip();
  const fight = game['fight'];
  fight.landings.clear();
  fight['local'].clear();
  fight.airdrops.length = 0;
  game.enemies.length = 0;
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  const aim = { x: -7, z: 0.5 };
  Object.assign(game.player, { x: 0.5, z: 0.5, aim });
  const add = (z: number) => {
    fight['spawn']('market', { x: -2.5, z });
    const unit = game.enemies.at(-1)!;
    Object.assign(unit, { hp: 1000, capacity: 1000, open: true, stun: 5, cooldown: 100 });
    return unit;
  };
  const primary = add(0.5);
  const neighbor = add(2.9);
  for (let i = 0; i < 80 && !neighbor.wet && !(neighbor.soak ?? 0); i++)
    game.step(STEP, { ...idle, aim, spray: true });
  expect(primary.hp).toBeLessThan(1000);
  expect(neighbor.hp).toBe(1000);
  expect((neighbor.soak ?? 0) > 0 || neighbor.wet > 0).toBe(true);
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
  // Match range through both flights, without approach drift or residual knockback.
  const contact = { x: 0.5, z: 4, vx: 0, vz: 0, travelX: 0, travelZ: 0 };
  Object.assign(unit, contact);
  const armoredHit = counterjetHit(fight, unit);

  advanceUntil(fight, () => unit.open === true);
  game.player.burstCooldown = 0;
  expect(unit.open).toBeTrue();
  Object.assign(unit, contact);
  expect(counterjetHit(fight, unit)).toBeCloseTo(armoredHit / 0.45);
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

test('a primed front washes outward and keeps moving after its head is gone', () => {
  const { game, fight, unit } = encounter('clerk', { x: 4.5, z: 3.5 });
  unit.stun = 1;
  const tile = game.map.tiles[cellAt(unit.x, unit.z)];
  tile.dirt = 1;
  place(game, 'sprinkler', { x: 2.5, z: 3.5 });
  const [head] = game.deployables;
  head.primed = true;
  tick(fight, 0.2);
  expect(head.primed).toBe(false);
  game.damageBuild(head, head.hp);
  tick(fight, 9 * STEP);
  expect(unit.hp).toBe(unit.capacity);
  expect(tile.wet).toBe(0);
  tick(fight, STEP);
  expect(unit.capacity - unit.hp).toBeCloseTo(6.3);
  expect(tile.dirt).toBeLessThan(0.6);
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

const boxSite = { x: 2.5, z: 0.5 };

function boxLane(x = 4.5, z = 0.5) {
  const { game, fight, unit } = encounter('clerk', { x, z });
  Object.assign(unit, { stun: 5, hp: 40 });
  place(game, 'cabinet', boxSite);
  const [box] = game.deployables;
  function flood(...points: Point[]) {
    for (const point of points) game.map.tiles[cellAt(point.x, point.z)].wet = 0.8;
  }
  return { game, fight, unit, box, flood };
}

test('a Switchbox waits for a connected wet bend and recovers after two combat seconds', () => {
  const { game, fight, unit, box, flood } = boxLane(4.5, 1.5);
  const east = { x: 3.5, z: 0.5 };
  const bend = { x: 3.5, z: 1.5 };
  tick(fight, 0.2);
  flood(box, bend, unit);
  tick(fight, 0.2);
  expect(unit.hp).toBe(40);
  expect(box.chargeCooldown ?? 0).toBe(0);

  flood(east);
  tick(fight, 0.2);
  expect(unit.hp).toBe(32);
  expect(unit.directHit).toBeUndefined();
  expect(unit.wet).toBe(0);
  expect(unit.stun).toBeCloseTo(4.4);
  expect(box.chargeCooldown).toBeCloseTo(2);
  const edges = game.events.filter((e) => e.kind === 'arc');
  expect(edges).toHaveLength(3);
  const route = [boxSite, east, bend, { x: 4.5, z: 1.5 }];
  for (let i = 1; i < route.length; i++) {
    const edge = edges.find((e) => e.from && distance(e.from, route[i - 1]) === 0);
    expect(edge?.at).toMatchObject(route[i]);
  }

  tick(fight, 2 - STEP);
  expect(unit.hp).toBe(32);
  tick(fight, STEP);
  expect(unit.hp).toBe(24);
  expect(game.events.filter((e) => e.kind === 'crackle')).toHaveLength(2);
});

test.each(['barrier', 'broken', 'claimed', 'fourth hop', 'airborne'] as const)(
  'no Switchbox discharge with a wet but ineligible path: %s',
  (reason) => {
    const { game, fight, unit, box, flood } = boxLane(reason === 'fourth hop' ? 6.5 : 4.5);
    const gap = { x: 3.5, z: 0.5 };
    if (reason === 'barrier') place(game, 'barrier', gap);
    if (reason === 'broken') game.damageBuild(box, 24);
    if (reason === 'claimed') game.map.tiles[cellAt(gap.x, gap.z)].claimed = true;
    if (reason === 'airborne') unit.kind = 'drone';
    flood(box, gap, { x: 4.5, z: 0.5 }, { x: 5.5, z: 0.5 }, unit);
    tick(fight, 0.4);
    expect(unit.hp).toBe(40);
    expect(box.chargeCooldown ?? 0).toBe(0);
    expect(game.events.some((e) => e.kind === 'crackle' || e.kind === 'arc')).toBe(false);
  },
);

test('the Switchbox waits for fresh sprinkler water to reach its circuit', () => {
  const { game, fight, unit } = boxLane();
  place(game, 'sprinkler', { x: 3.5, z: 0.5 });
  expect(game.points).toBe(4);
  tick(fight, 0.2);
  expect(unit.hp).toBe(40);
  tick(fight, 0.2);
  expect(unit.hp).toBeCloseTo(40 - 6.5 * 0.2 - 8);
  expect(game.events.filter((e) => e.kind === 'crackle')).toHaveLength(1);
});

test('overlapping Switchboxes spend only the lowest cell on a shared target', () => {
  const { game, fight, unit, box, flood } = boxLane(3.5);
  expect(game.place({ x: 4.5, z: 0.5 })).toBe(true);
  const other = game.deployables[1];
  game.deployables.reverse();
  flood(box, unit, other);
  tick(fight, 0.2);
  expect(unit.hp).toBe(32);
  expect(box.chargeCooldown).toBeCloseTo(2);
  expect(other.chargeCooldown ?? 0).toBe(0);
  expect(game.events.filter((e) => e.kind === 'crackle')).toMatchObject([{ at: boxSite }]);
  tick(fight, 0.2);
  expect(unit.hp).toBe(24);
  expect(other.chargeCooldown).toBeCloseTo(2);
});

test('a Switchbox chooses three targets by depth then ID and shares the trunk arc', () => {
  const { game, fight, unit, box, flood } = boxLane(5.5);
  fight['spawn']('clerk', { x: 4.5, z: -0.5 });
  fight['spawn']('clerk', { x: 4.5, z: 0.5 });
  fight['spawn']('clerk', { x: 3.5, z: 0.5 });
  const [, tied, middle, near] = fight.enemies;
  for (const enemy of fight.enemies) Object.assign(enemy, { stun: 1, hp: 40 });
  flood(box, ...fight.enemies);
  fight.enemies.reverse();
  tick(fight, 0.2);
  expect([near.hp, middle.hp, unit.hp, tied.hp]).toEqual([32, 32, 32, 40]);
  expect(game.events.filter((e) => e.kind === 'arc')).toHaveLength(3);
  expect(game.events.filter((e) => e.kind === 'crackle')).toHaveLength(1);
});

const conductorSpray = { ...idle, spray: true, aim: { x: 12, z: 0.5 } };

function conductorLane() {
  const game = new Game(true, 23);
  game.skip();
  const fight = game['fight'];
  fight.landings.clear();
  fight['local'].clear();
  fight['airdropClock'] = Infinity;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  for (const tile of game.map.tiles) tile.solid = false;
  Object.assign(game.player, { x: 0.5, z: 0.5, nozzle: 'conductor', water: 100, tank: 100 });
  return { game, fight };
}

function conductorBot(game: Game, x: number, z: number, kind: EnemyKind = 'clerk') {
  game['fight']['spawn'](kind, { x, z });
  const unit = game.enemies.at(-1)!;
  Object.assign(unit, { stun: 5, hp: 100, capacity: 100 });
  return unit;
}

function fixedRandom(game: Game, value: number) {
  Object.defineProperty(game, 'random', {
    configurable: true,
    writable: true,
    value: () => value,
  });
}

test('Conductor streams one lightning arc per held tick and stops on release or an empty capacitor', () => {
  const { game, fight } = conductorLane();
  const bot = conductorBot(game, 3.5, 0.5);
  const water = game.player.water;
  game.step(STEP, conductorSpray);
  expect(game.player.spraying).toBe(true);
  expect(game.player.streamLanes).toHaveLength(0);
  const arcs = game.events.filter((event) => event.kind === 'arc');
  expect(arcs).toHaveLength(1);
  expect(arcs[0]).toMatchObject({
    from: { x: 0.5, z: 0.5 },
    at: { x: 3.5, z: 0.5 },
  });
  expect(bot.hp).toBeCloseTo(99.68, 8);
  expect(game.player.water).toBe(water);
  expect(game.liters).toBe(0);
  expect(game.player.capacitor).toBeCloseTo(
    CONDUCTOR_CAPACITOR_MAX - STEP * CONDUCTOR_CAPACITOR_DRAIN * game.rules.nozzle.conductor.consumption,
    8,
  );
  const afterFirst = game.player.capacitor;
  expect(fight.zapCooldown).toBeGreaterThan(0);
  expect(fight.zapCooldown).toBeLessThanOrEqual(ZAP_COOLDOWN_SECONDS);
  game.events.length = 0;
  game.step(STEP, conductorSpray);
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(1);
  expect(bot.hp).toBeCloseTo(99.68, 8);
  expect(game.player.capacitor).toBeLessThan(afterFirst);
  expect(game.player.water).toBe(water);
  const beforeRelease = game.player.capacitor;
  game.events.length = 0;
  game.step(STEP, idle);
  expect(game.events.some((event) => event.kind === 'arc')).toBe(false);
  expect(game.player.spraying).toBe(false);
  expect(game.player.capacitor).toBe(beforeRelease);
  game.player.capacitor = 0;
  game.events.length = 0;
  game.step(STEP, conductorSpray);
  expect(game.events.some((event) => event.kind === 'arc')).toBe(false);
  expect(game.player.spraying).toBe(false);
  expect(bot.hp).toBeCloseTo(99.68, 8);
  game.player.water = 0;
  game.player.capacitor = CONDUCTOR_CAPACITOR_MAX;
  game.events.length = 0;
  game.step(STEP, conductorSpray);
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(1);
  expect(game.player.spraying).toBe(true);
  expect(game.player.water).toBe(0);
});

test('Conductor fires empty-air arcs along aim until blocked or depleted', () => {
  const { game } = conductorLane();
  conductorBot(game, 60, 60);
  const aim = { x: 0.5, z: 12 };
  const input = { ...idle, spray: true, aim };
  const water = game.player.water;
  game.timer = 60;
  game.step(STEP, input);
  const arcs = game.events.filter((event) => event.kind === 'arc');
  expect(arcs).toHaveLength(1);
  expect(arcs[0]).toMatchObject({ from: { x: 0.5, z: 0.5 } });
  const range = zapReach(
    (7.6 + game.levels.reach * 1.5) * game.rules.nozzle.conductor.reach * game.rules.mod.standard.reach,
  );
  expect(arcs[0].at.x).toBeCloseTo(0.5, 8);
  expect(arcs[0].at.z).toBeCloseTo(0.5 + range, 8);
  expect(game.player.spraying).toBe(true);
  expect(game.player.water).toBe(water);
  expect(game.liters).toBe(0);
  expect(game.player.capacitor).toBeLessThan(CONDUCTOR_CAPACITOR_MAX);
  expect(game.events.some((event) => event.kind === 'crackle')).toBe(false);
  game.events.length = 0;
  game.step(STEP, input);
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(1);
  game.events.length = 0;
  game.step(STEP, idle);
  expect(game.events.some((event) => event.kind === 'arc')).toBe(false);
  expect(game.player.spraying).toBe(false);

  game.map.tiles[cellAt(0.5, 3.5)].solid = true;
  game.events.length = 0;
  game.step(STEP, input);
  const clipped = game.events.filter((event) => event.kind === 'arc');
  expect(clipped).toHaveLength(1);
  expect(clipped[0].at.x).toBeCloseTo(0.5, 8);
  expect(clipped[0].at.z).toBeGreaterThan(2.9);
  expect(clipped[0].at.z).toBeLessThan(4.1);
  game.map.tiles[cellAt(0.5, 3.5)].solid = false;

  game.player.capacitor = 0;
  game.events.length = 0;
  game.step(STEP, input);
  expect(game.events.some((event) => event.kind === 'arc')).toBe(false);
  expect(game.player.spraying).toBe(false);
});

test('Conductor capacitor recharges from movement, not standing still, and resumes the stream', () => {
  const { game } = conductorLane();
  conductorBot(game, 60, 60);
  game.timer = 60;
  const p = game.player;
  p.capacitor = 0;
  for (let i = 0; i < 10; i++) game.step(STEP, idle);
  expect(p.capacitor).toBe(0);
  const startX = p.x;
  const startZ = p.z;
  const water = p.water;
  for (let i = 0; i < 20; i++) game.step(STEP, { ...idle, x: 1, z: 0 });
  const moved = Math.hypot(p.x - startX, p.z - startZ);
  expect(moved).toBeGreaterThan(0.5);
  expect(p.capacitor).toBeCloseTo(
    Math.min(CONDUCTOR_CAPACITOR_MAX, moved * CONDUCTOR_CAPACITOR_CHARGE),
    6,
  );
  expect(p.capacitor).toBeGreaterThan(0);
  expect(p.water).toBe(water);
  const beforeHold = p.capacitor;
  game.events.length = 0;
  game.step(STEP, { ...idle, spray: true, aim: { x: p.x + 5, z: p.z } });
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(1);
  expect(p.spraying).toBe(true);
  expect(p.capacitor).toBeLessThan(beforeHold);
});

test('Conductor capacitor also charges from movement during prep', () => {
  const game = new Game(true, 23);
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  for (const tile of game.map.tiles) tile.solid = false;
  Object.assign(game.player, { x: 0.5, z: 0.5, capacitor: 0 });
  expect(game.phase).toBe('prep');
  const water = game.player.water;
  for (let i = 0; i < 20; i++) game.step(STEP, { ...idle, x: 1, z: 0 });
  expect(game.player.moving).toBe(true);
  expect(game.player.capacitor).toBeGreaterThan(0);
  expect(game.player.water).toBe(water);
});

test('Conductor drains to zero while firing whether moving or using a stale Flow Saver, and only recharges after release', () => {
  for (const moving of [false, true]) {
    for (const mutator of ['standard', 'saver'] as const) {
      const { game } = conductorLane();
      conductorBot(game, 60, 60);
      game.timer = 60;
      const p = game.player;
      p.mutator = mutator;
      const water = p.water;
      const flow = game.rules.nozzle.conductor.consumption;
      game.events.length = 0;
      for (let i = 0; i < 30; i++) {
        const dir = moving ? (Math.floor(i / 10) % 2 === 0 ? 1 : -1) : 0;
        game.step(STEP, {
          ...idle,
          x: dir,
          spray: true,
          aim: { x: p.x + 5, z: p.z },
        });
      }
      expect(p.capacitor).toBeCloseTo(
        CONDUCTOR_CAPACITOR_MAX - 30 * STEP * CONDUCTOR_CAPACITOR_DRAIN * flow,
        6,
      );
      expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(30);
      expect(p.water).toBe(water);
      p.capacitor = 0.5;
      for (let i = 0; i < 10 && p.capacitor > 0; i++) {
        game.step(STEP, { ...idle, x: moving ? -1 : 0, spray: true, aim: { x: p.x - 5, z: p.z } });
      }
      expect(p.capacitor).toBe(0);
      game.events.length = 0;
      for (let i = 0; i < 20; i++) {
        game.step(STEP, { ...idle, x: moving ? 1 : 0, spray: true, aim: { x: p.x + 5, z: p.z } });
      }
      expect(game.events.some((event) => event.kind === 'arc')).toBe(false);
      expect(p.spraying).toBe(false);
      expect(p.capacitor).toBe(0);
      expect(p.water).toBe(water);
      let x = p.x;
      let moved = 0;
      for (let i = 0; i < 20; i++) {
        game.step(STEP, { ...idle, x: moving ? -1 : 0 });
        moved += Math.abs(p.x - x);
        x = p.x;
      }
      if (moving) {
        expect(moved).toBeGreaterThan(0.01);
        expect(p.capacitor).toBeCloseTo(moved * CONDUCTOR_CAPACITOR_CHARGE, 6);
      } else {
        expect(p.capacitor).toBe(0);
      }
      expect(p.water).toBe(water);
    }
  }
});

test('an unsoaked Conductor pulse zaps every peer in its one jump layer', () => {
  const { game, fight } = conductorLane();
  const primary = conductorBot(game, 3.5, 0.5);
  const neighbor = conductorBot(game, 5.5, 0.5);
  const extra = conductorBot(game, 7.5, 0.5);
  const far = conductorBot(game, 13.5, 0.5);
  game.step(STEP, conductorSpray);
  expect(primary.hp).toBeCloseTo(99.68, 8);
  expect(neighbor.hp).toBeCloseTo(99.76, 8);
  expect(extra.hp).toBeCloseTo(99.76, 8);
  expect(far.hp).toBe(100);
  const arcs = game.events.filter((event) => event.kind === 'arc');
  expect(arcs).toHaveLength(3);
  expect(arcs[0]).toMatchObject({ from: { x: 0.5, z: 0.5 }, at: { x: 3.5, z: 0.5 } });
  expect(arcs[1]).toMatchObject({ from: { x: 3.5, z: 0.5 }, at: { x: 5.5, z: 0.5 } });
  expect(arcs[2]).toMatchObject({ from: { x: 3.5, z: 0.5 }, at: { x: 7.5, z: 0.5 } });
  expect(game.events.filter((event) => event.kind === 'crackle')).toHaveLength(1);
  expect(primary.scrambleUntil).toBeGreaterThan(0);
  expect(neighbor.scrambleUntil).toBeGreaterThan(0);
  expect(extra.scrambleUntil).toBeGreaterThan(0);
  expect(far.scrambleUntil).toBeUndefined();
  expect(Math.hypot(primary.scrambleDx!, primary.scrambleDz!)).toBeCloseTo(1, 8);
  const status = fight.context.statuses.get(primary.id);
  expect(status?.slow).toBe(ZAP_UNSOAKED_SLOW);
  expect(status?.slowUntil).toBeGreaterThan(game.combatTick);
  for (const bot of [neighbor, extra]) {
    const hit = fight.context.statuses.get(bot.id);
    expect(hit?.slow).toBe(ZAP_UNSOAKED_SLOW);
    expect(hit?.slowUntil).toBeGreaterThan(game.combatTick);
  }
  expect(fight.context.statuses.get(far.id)).toBeUndefined();
  const slowUntil = status?.slowUntil;
  game.events.length = 0;
  game.step(STEP, conductorSpray);
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(3);
  expect(primary.hp).toBeCloseTo(99.68, 8);
  expect(neighbor.hp).toBeCloseTo(99.76, 8);
  expect(extra.hp).toBeCloseTo(99.76, 8);
  expect(fight.context.statuses.get(primary.id)?.slowUntil).toBe(slowUntil);
});

test('Conductor discharges eight times per second while arcs keep firing every tick', () => {
  const { game, fight } = conductorLane();
  const primary = conductorBot(game, 3.5, 0.5);
  for (let i = 0; i < 60; i++) game.step(STEP, conductorSpray);
  expect(game.events.filter((event) => event.kind === 'crackle')).toHaveLength(8);
  expect(game.events.filter((event) => event.kind === 'arc')).toHaveLength(60);
  expect(primary.hp).toBeCloseTo(100 - 8 * 0.32, 8);
  expect(primary.hp).toBeGreaterThan(97);
  expect(fight.zapCooldown).toBeLessThanOrEqual(ZAP_COOLDOWN_SECONDS);
});

test('a soaked Conductor pulse zaps every peer in radius, not one chain path', () => {
  const { game, fight } = conductorLane();
  const primary = conductorBot(game, 2.5, 0.5);
  const left = conductorBot(game, 5.5, 2.5);
  const right = conductorBot(game, 5.5, -1.5);
  const far = conductorBot(game, 8.5, 4.5);
  for (const bot of [primary, left, right, far]) bot.wet = 1;
  game.step(STEP, conductorSpray);
  expect(primary.hp).toBeCloseTo(92, 8);
  expect(left.hp).toBeCloseTo(94, 8);
  expect(right.hp).toBeCloseTo(94, 8);
  expect(far.hp).toBeCloseTo(96, 8);
  const arcs = game.events.filter((event) => event.kind === 'arc');
  expect(arcs).toHaveLength(4);
  expect(new Set(arcs.map((arc) => `${arc.at.x},${arc.at.z}`)).size).toBe(4);
  expect(game.events.filter((event) => event.kind === 'crackle')).toHaveLength(1);
  for (const bot of [primary, left, right, far]) {
    expect(bot.scrambleUntil).toBeGreaterThan(0);
    expect(fight.context.statuses.get(bot.id)?.slowUntil).toBeUndefined();
  }
});

test('a soaked primary chains three jumps with linear falloff and distinct targets', () => {
  const { game } = conductorLane();
  const bots = [2, 6, 10, 14].map((x) => conductorBot(game, x, 0.5));
  for (const bot of bots) bot.wet = 1;
  game.step(STEP, { ...conductorSpray, aim: { x: 12, z: 0.5 } });
  expect(bots.map((bot) => bot.hp)).toEqual([92, 94, 96, 98]);
  const arcs = game.events.filter((event) => event.kind === 'arc');
  expect(arcs).toHaveLength(4);
  expect(arcs.map((arc) => arc.from)).toEqual([
    { x: 0.5, z: 0.5 },
    { x: 2, z: 0.5 },
    { x: 6, z: 0.5 },
    { x: 10, z: 0.5 },
  ]);
  expect(arcs.map((arc) => arc.at)).toEqual([
    { x: 2, z: 0.5 },
    { x: 6, z: 0.5 },
    { x: 10, z: 0.5 },
    { x: 14, z: 0.5 },
  ]);
  expect(game.events.filter((event) => event.kind === 'crackle')).toHaveLength(1);
  expect(new Set(arcs.map((arc) => arc.at.x)).size).toBe(4);
});

test('zapped bots scramble along the random direction and resume hunting after the pulse', () => {
  const { game } = conductorLane();
  fixedRandom(game, 0);
  const bot = conductorBot(game, 6.5, 0.5);
  bot.stun = 0;
  for (let i = 0; i < 3; i++) game.step(STEP, idle);
  const beforeZap = bot.x;
  expect(beforeZap).toBeLessThan(6.5);
  game.step(STEP, conductorSpray);
  expect(bot.scrambleDx).toBeCloseTo(1, 8);
  expect(bot.scrambleDz).toBeCloseTo(0, 8);
  expect(bot.scrambleUntil).toBeGreaterThan(0);
  expect(bot.x).toBeGreaterThan(beforeZap);
  const wander = bot.x;
  for (let i = 0; i < 20; i++) game.step(STEP, idle);
  expect(bot.x).toBeGreaterThan(wander);
  expect(bot.scrambleUntil).toBeGreaterThan(0);
  for (let i = 0; i < 40; i++) game.step(STEP, idle);
  expect(bot.scrambleUntil).toBeUndefined();
  const turned = bot.x;
  for (let i = 0; i < 12; i++) game.step(STEP, idle);
  expect(bot.x).toBeLessThan(turned);
});

test('an unsoaked Conductor stream mostly debuffs while a soaked clerk takes heavy damage', () => {
  const dryLane = conductorLane();
  const dry = conductorBot(dryLane.game, 3.5, 0.5);
  const wetLane = conductorLane();
  const wet = conductorBot(wetLane.game, 3.5, 0.5);
  wet.wet = 1;
  for (let i = 0; i < 60; i++) {
    dryLane.game.step(STEP, conductorSpray);
    wetLane.game.step(STEP, conductorSpray);
  }
  expect(dry.hp).toBeCloseTo(100 - 8 * 0.32, 8);
  expect(dry.hp).toBeGreaterThan(97);
  expect(dry.scrambleUntil).toBeGreaterThan(0);
  expect(dryLane.fight.context.statuses.get(dry.id)?.slow).toBe(ZAP_UNSOAKED_SLOW);
  expect(dryLane.fight.context.statuses.get(dry.id)?.slowUntil).toBeGreaterThan(dryLane.game.combatTick);
  expect(wet.hp).toBeCloseTo(100 - 8 * 8, 8);
  expect(wet.hp).toBe(36);
  expect(wet.scrambleUntil).toBeGreaterThan(0);
  expect(wetLane.fight.context.statuses.get(wet.id)?.slowUntil).toBeUndefined();
});

test('the unsoaked slow cuts scramble speed, refreshes on reapply and expires', () => {
  const dryLane = conductorLane();
  fixedRandom(dryLane.game, 0);
  const dry = conductorBot(dryLane.game, 6.5, 0.5);
  dry.stun = 0;
  const wetLane = conductorLane();
  fixedRandom(wetLane.game, 0);
  const wet = conductorBot(wetLane.game, 6.5, 0.5);
  wet.stun = 0;
  wet.wet = 1;

  dryLane.game.step(STEP, conductorSpray);
  wetLane.game.step(STEP, conductorSpray);
  const dryStart = dry.x;
  const wetStart = wet.x;
  for (let i = 0; i < 24; i++) {
    dryLane.game.step(STEP, idle);
    wetLane.game.step(STEP, idle);
  }
  const dryMoved = dry.x - dryStart;
  const wetMoved = wet.x - wetStart;
  expect(dryMoved).toBeGreaterThan(0);
  expect(wetMoved).toBeGreaterThan(dryMoved);
  expect(dryMoved / wetMoved).toBeCloseTo(1 - ZAP_UNSOAKED_SLOW, 2);

  const status = dryLane.fight.context.statuses.get(dry.id)!;
  const zapTick = dryLane.game.combatTick - 25;
  expect(status.slow).toBe(ZAP_UNSOAKED_SLOW);
  expect(status.slowUntil).toBe(zapTick + Math.round(ZAP_UNSOAKED_SLOW_SECONDS / STEP));
  const firstUntil = status.slowUntil!;

  const beforeReapply = dryLane.game.combatTick;
  dryLane.game.step(STEP, conductorSpray);
  expect(status.slow).toBe(ZAP_UNSOAKED_SLOW);
  expect(status.slowUntil).toBe(beforeReapply + Math.round(ZAP_UNSOAKED_SLOW_SECONDS / STEP));
  expect(status.slowUntil).toBeGreaterThan(firstUntil);

  for (let i = 0; i < Math.round(ZAP_UNSOAKED_SLOW_SECONDS / STEP); i++) dryLane.game.step(STEP, idle);
  expect(status.slowUntil).toBeLessThanOrEqual(dryLane.game.combatTick);
  const expiredX = dry.x;
  for (let i = 0; i < 20; i++) dryLane.game.step(STEP, idle);
  expect(dry.x).toBeLessThan(expiredX);

  const strongLane = conductorLane();
  const strong = conductorBot(strongLane.game, 3.5, 0.5);
  const strongStatus = strongLane.fight.context.status(strong);
  strongStatus.slow = 0.6;
  strongStatus.slowUntil = strongLane.game.combatTick + 5;
  const strongUntil = strongStatus.slowUntil;
  strongLane.game.step(STEP, conductorSpray);
  expect(strongStatus.slow).toBe(0.6);
  expect(strongStatus.slowUntil).toBe(strongUntil);
});

test('a scrambled bot slides on walls instead of tunneling through them', () => {
  const { game } = conductorLane();
  fixedRandom(game, 0);
  const bot = conductorBot(game, 2.5, 0.5);
  bot.stun = 0;
  game.map.tiles[cellAt(3.5, 0.5)].solid = true;
  game.step(STEP, { ...conductorSpray, aim: { x: 5, z: 0.5 } });
  expect(bot.scrambleDx).toBeCloseTo(1, 8);
  const start = bot.x;
  for (let i = 0; i < 20; i++) game.step(STEP, idle);
  expect(bot.x).toBeGreaterThan(start);
  expect(bot.x).toBeLessThan(3);
  expect(game.map.tiles[cellAt(bot.x, bot.z)].solid).toBe(false);
});

function hydrogenicLane() {
  const rules = applyEdits(DEFAULT_RULES, [
    { kind: 'number', key: 'mechanic.W06.missChance', value: 0 },
  ]);
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true, rules });
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(game.player, {
    x: 0.5,
    z: 0.5,
    water: 1000,
    tank: 1000,
    nozzle: 'W06',
    aim: { x: 12, z: 0.5 },
  });
  game.skip();
  const fixture = (id: string, x: number) =>
    game.spawnFixture({
      id,
      kind: 'clerk',
      hp: 1000,
      position: { x, z: 0.5 },
      variant: 'normal',
      controller: 'fixed',
      facing: 0,
      count: 1,
      tick: 0,
      spacing: 0,
    });
  return { game, first: fixture('first', 2.5), second: fixture('second', 4.5) };
}

test('Pulse and Counterjet detonate Hydrogenic bubbles selected or not', () => {
  for (const source of ['pulse', 'counterjet'] as const) {
    for (const selected of [false, true]) {
      const { game, first, second } = hydrogenicLane();
      const aim = { x: 12, z: 0.5 };
      const rule = game.rules.mechanic.W06;
      const bubbles = new Set<number>();
      game.events.length = 0;
      const hold = rule.interval * 20;
      for (let tick = 0; tick < hold; tick++) {
        game.step(STEP, { ...idle, aim, spray: true });
        for (const mark of game.effects) {
          const extra = mark as unknown as Record<string, unknown>;
          if (mark.source === 'W06' && extra.bubble === true && typeof extra.bubbleId === 'number')
            bubbles.add(extra.bubbleId);
        }
      }
      for (let i = 0; i < 40; i++) game.step(STEP, { ...idle, aim });
      expect(bubbles.size).toBe(20 * rule.bubbles);
      expect(game.events.filter((event) => event.kind === 'latch').length).toBeGreaterThanOrEqual(2);
      expect(first.hp).toBeLessThan(1000);
      expect(second.hp).toBeLessThan(1000);
      if (!selected) game.player.nozzle = 'narrow';
      game.step(STEP, { ...idle, aim });
      const before = [first.hp, second.hp];
      game.events.length = 0;
      game.step(STEP, {
        ...idle,
        aim,
        pulse: source === 'pulse',
        burst: source === 'counterjet',
      });
      const burst = hydrogenicBurstDamage(15, game.rules.mechanic.W06.burst);
      const bursts = game.events.filter(
        (event) =>
          event.kind === 'burst' &&
          (distance(event.at, first) < 0.1 || distance(event.at, second) < 0.1),
      );
      expect(bursts).toHaveLength(2);
      expect(second.hp).toBeCloseTo(before[1] - 2 * burst, 4);
      expect(first.hp).toBeLessThanOrEqual(before[0] - 2 * burst + 1e-8);
      expect(first.wet).toBeGreaterThan(0);
      expect(second.wet).toBeGreaterThan(0);
    }
  }
});

function hydrogenicAttached(game: Game, id: number) {
  let count = 0;
  for (let i = game.effects.length - 1; i >= 0; i--) {
    const mark = game.effects[i] as unknown as Record<string, unknown>;
    if (mark.source === 'W06' && mark.shape === 'disk' && mark.bubble !== true && mark.target === id) {
      count = Number(mark.bubbles ?? 0);
      break;
    }
  }
  return count;
}

test('Conductor electric discharge bursts and soaks Hydrogenic bubbles, Oxygenic suppresses it', () => {
  for (const mutator of ['standard', 'M29'] as const) {
    const { game } = conductorLane();
    Object.assign(game.player, { nozzle: 'W06', mutator, water: 1000, tank: 1000 });
    const unit = conductorBot(game, 3.5, 0.5);
    Object.assign(unit, { hp: 1000, capacity: 1000 });
    const aim = { x: unit.x, z: unit.z };
    for (let i = 0; i < 120; i++) game.step(STEP, { ...idle, aim, spray: true });
    const count = hydrogenicAttached(game, unit.id);
    expect(count).toBe(15);
    expect(unit.hp).toBeLessThan(1000);
    expect(unit.wet).toBe(0);
    expect(unit.soak ?? 0).toBe(0);
    if (mutator === 'M29') expect(unit.corrosion ?? 0).toBeGreaterThan(0);
    const burst = hydrogenicBurstDamage(count, game.rules.mechanic.W06.burst);
    game.player.nozzle = 'conductor';
    game.player.capacitor = CONDUCTOR_CAPACITOR_MAX;
    game.player.aim = aim;
    game.events.length = 0;
    const before = unit.hp;
    game.step(STEP, { ...idle, aim, spray: true });
    expect(game.events.some((event) => event.kind === 'arc')).toBe(true);
    if (mutator === 'standard') {
      expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(1);
      expect(before - unit.hp).toBeCloseTo(burst + 0.32, 4);
      expect(unit.wet).toBeGreaterThan(0);
      expect(unit.soak).toBeCloseTo(1, 5);
    } else {
      expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(0);
      expect(before - unit.hp).toBeCloseTo(0.32, 4);
      expect(unit.wet).toBe(0);
      expect(unit.soak ?? 0).toBe(0);
    }
  }
});

test('Switchbox electric arcs burst and soak Hydrogenic bubbles, Oxygenic suppresses it', () => {
  for (const mutator of ['standard', 'M29'] as const) {
    const { game } = conductorLane();
    Object.assign(game.player, { nozzle: 'W06', mutator, water: 1000, tank: 1000 });
    const unit = conductorBot(game, 3.5, 0.5);
    Object.assign(unit, { hp: 1000, capacity: 1000 });
    const aim = { x: unit.x, z: unit.z };
    for (let i = 0; i < 120; i++) game.step(STEP, { ...idle, aim, spray: true });
    const count = hydrogenicAttached(game, unit.id);
    expect(count).toBe(15);
    expect(unit.wet).toBe(0);
    game.deployables.push({ x: 2.5, z: 0.5, kind: 'cabinet', hp: 24, capacity: 24 });
    for (const x of [2.5, 3.5]) game.map.tiles[cellAt(x, 0.5)].wet = 0.8;
    game.events.length = 0;
    const before = unit.hp;
    for (let i = 0; i < 15 && !game.events.some((event) => event.kind === 'arc'); i++)
      game.step(STEP, idle);
    expect(game.events.some((event) => event.kind === 'arc')).toBe(true);
    const burst = hydrogenicBurstDamage(count, game.rules.mechanic.W06.burst);
    if (mutator === 'standard') {
      expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(1);
      expect(before - unit.hp).toBeCloseTo(burst + 8, 4);
      expect(unit.wet).toBeGreaterThan(0);
      expect(unit.soak).toBeCloseTo(1, 5);
    } else {
      expect(game.events.filter((event) => event.kind === 'burst')).toHaveLength(0);
      expect(before - unit.hp).toBeCloseTo(8, 4);
      expect(unit.wet).toBe(0);
      expect(unit.soak ?? 0).toBe(0);
      expect(unit.corrosion ?? 0).toBeGreaterThan(0);
    }
  }
});

test.each(['sprinkler', 'cabinet'] as const)('clankers dismantle an unattended %s', (kind) => {
  const site = { x: 3.5, z: 3.5 };
  const { game, fight, unit } = encounter('clerk', { x: 3.5, z: 5.15 });
  Object.assign(game.player, farShore);
  place(game, kind, site);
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
  const marked = { x: 0.5, z: 2.25 };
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

function rollerLane() {
  const game = new Game(true, 23);
  const fight = new Fight(game);
  Object.assign(game.player, { x: 4.5, z: 0.5 });
  fight['spawn']('dozer', { x: 0.5, z: 0.5 }, false, false, false, false, true);
  const [unit] = fight.enemies;
  unit.cooldown = 0;
  return { game, fight, unit };
}

test('bait a Roller through a light hull into a barricade without damaging cover', () => {
  const { game, fight, unit } = rollerLane();
  place(game, 'barrier', { x: 6.5, z: 0.5 });
  const barrier = game.obstacle(cellAt(6.5, 0.5))!;
  fight['spawn']('clerk', { x: 3.5, z: 0.8 });
  const light = fight.enemies[1];
  Object.assign(light, { hp: 60, stun: 2 });
  tick(fight, STEP);
  expect(unit.roll!.length).toBeGreaterThan(4);
  expect(unit.roll!.length).toBeLessThan(5.5);
  game.player.z += 2;
  advanceUntil(fight, () => light.hp < 60);
  expect(light.vz).toBeGreaterThan(0);
  advanceUntil(fight, () => !unit.roll);

  expect(light.hp).toBe(44);
  expect(light.wet).toBe(0);
  expect(light.directHit).toBeUndefined();
  expect(game.player.hp).toBe(100);
  expect(unit.x).toBeLessThan(6);
  expect(unit.hp).toBe(unit.capacity - 20);
  expect(unit.stun).toBeCloseTo(0.8);
  expect(unit.cooldown).toBeCloseTo(2.5);
  expect(barrier.hp).toBe(barrier.capacity);
  expect(game.events.filter((event) => event.kind === 'crash')).toHaveLength(1);
});

test('a heavy stops the Roller before a covered light hull or mech can be hit', () => {
  const { fight, unit, game } = rollerLane();
  fight['spawn']('dozer', { x: 2.5, z: 0.5 });
  fight['spawn']('clerk', { x: 3.5, z: 0.5 });
  const [, heavy, light] = fight.enemies;
  heavy.stun = light.stun = 2;
  tick(fight, 1.3);
  expect(unit.x).toBeLessThan(heavy.x);
  expect(unit.hp).toBe(unit.capacity - 20);
  expect(heavy.hp).toBe(heavy.capacity);
  expect(light.hp).toBe(light.capacity);
  expect(game.player.hp).toBe(100);
});

test('a paid Counterjet shoves the Roller but its bolt guard cannot parry the drum', () => {
  const { fight, unit, game } = rollerLane();
  advanceUntil(fight, () => distance(unit, game.player) <= 1.1);
  game.player.aim = { x: unit.x, z: unit.z };
  counterjetHit(fight, unit);
  expect(unit.vx).toBeLessThan(0);
  expect(game.player.burstCooldown).toBeGreaterThan(0);
  tick(fight, 0.15);
  expect(game.player.hp).toBe(84);
  expect(unit.roll).toBeUndefined();
  expect(game.events.some((event) => event.kind === 'perfect')).toBe(false);
});

test('knockback moves the locked corridor; killing the shooter cancels the charge', () => {
  const { fight, unit, game } = rollerLane();
  tick(fight, STEP);
  game.map.tiles[cellAt(3.5, 1.5)].solid = true;
  unit.vz = 6;
  tick(fight, 0.3);
  expect(unit.z).toBeGreaterThan(1);
  expect(unit.roll!.dz).toBeCloseTo(0);
  expect(unit.roll!.length).toBeLessThan(3);
  unit.hp = 0;
  tick(fight, 1.5);
  expect(fight.enemies).toHaveLength(0);
  expect(game.player.hp).toBe(100);
  expect(game.events.some((e) => e.kind === 'crash')).toBe(false);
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

test('a hard ram bowls a surviving clerk into a barrier without battering the barrier', () => {
  const { game, fight, unit } = encounter('clerk', { x: 5.5, z: 0.5 });
  place(game, 'barrier', { x: 6.5, z: 0.5 });
  const barrier = game.obstacle(cellAt(6.5, 0.5))!;
  unit.hp = unit.capacity = 60;
  unit.stun = 1;
  fight.ramGlide({ x: 4.5, z: 0.5 }, { x: 5.4, z: 0.5 }, 13);
  const afterRam = unit.hp;
  tick(fight, 0.3);

  expect(unit.hp).toBeCloseTo(afterRam - 12);
  expect(unit.x).toBeLessThan(6);
  expect(unit.vx).toBeCloseTo(0);
  expect(barrier.hp).toBe(barrier.capacity);
  expect(game.events.filter((e) => e.kind === 'skid')).toHaveLength(1);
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
