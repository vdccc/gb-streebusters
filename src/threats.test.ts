import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { HAULER_JET_SECONDS, MAX_THREAT_BOLTS, ThreatRack, threatPattern } from './threats';
import { cellAt } from './world';

const idle = { x: 0, z: 0, aim: { x: -3.5, z: -0.5 }, spray: false, burst: false, pulse: false };

function encounter(wave = 2, kind: 'dozer' | 'replicator' | 'sludge' = 'dozer', short = true) {
  const game = new Game(short, 23, false);
  game.wave = wave;
  const fight = new Fight(game);
  fight['spawn'](kind, idle.aim);
  const unit = fight.enemies[0];
  expect(unit.kind).toBe(kind);
  fight.clear();
  Object.assign(unit, idle.aim, { cooldown: 0, waypoint: -1, travelX: 0, travelZ: 0 });
  Object.assign(game.player, { x: 0.5, z: -0.5, aim: { ...idle.aim } });
  fight.enemies.push(unit);
  return { game, fight, unit };
}

function advance(fight: Fight, seconds: number) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) fight.step(STEP, idle);
}

test('all ranged volleys charge in half the time and travel twice the distance per tick', () => {
  for (const [kind, wave, duration, speed] of [
    ['dozer', 2, 0.43, 10.8],
    ['dozer', 6, 0.43, 10.8],
    ['replicator', 7, 0.525, 8.9],
  ] as const) {
    const { game, fight, unit } = encounter(wave, kind);
    game.player.x = -0.5;
    fight.step(STEP, idle);
    expect(unit.threat?.duration).toBe(duration);
    advance(fight, (Math.ceil(duration / STEP) - 1) * STEP);
    expect(fight.threats.bolts).toHaveLength(0);
    fight.step(STEP, idle);
    const bolts = fight.threats.bolts;
    expect(bolts).toHaveLength(threatPattern(kind, wave)!.offsets.length);
    const starts = bolts.map(({ x, z }) => ({ x, z }));
    fight.step(STEP, idle);
    for (const [i, b] of bolts.entries()) {
      expect(Math.hypot(b.x - starts[i].x, b.z - starts[i].z)).toBeCloseTo(speed * STEP, 8);
    }
  }
});

test('a charging dozer turns slowly, then locks its three visible lanes in time to dodge', () => {
  const { game, fight, unit } = encounter();
  fight.step(STEP, idle);
  const mark = unit.threat!;
  expect(mark.rays).toHaveLength(3);
  expect(mark.heading).toBeCloseTo(0);
  expect(mark.from).toEqual(idle.aim);
  game.player.z = -2.85;
  advance(fight, 0.2);
  expect(unit.threat).toBe(mark);
  expect(mark.heading).toBeCloseTo(-0.174);
  expect(unit.facing).toBeCloseTo(Math.PI / 2 - mark.heading);
  expect(fight.threats.bolts).toHaveLength(0);
  expect(unit.windup).toBeCloseTo(0.23);
  fight.step(STEP, idle);
  const locked = mark.heading;
  game.player.z = -0.5;
  advance(fight, 0.1);
  expect(mark.heading).toBe(locked);
  advance(fight, 0.15);
  expect(unit.threat).toBeUndefined();
  expect(fight.threats.bolts).toHaveLength(3);
  expect(fight.threats.bolts[1].dx).toBeCloseTo(mark.rays[1].dx);
  expect(fight.threats.bolts[1].dz).toBeCloseTo(mark.rays[1].dz);
  advance(fight, 1.2);
  expect(game.player.hp).toBe(100);
  expect(fight.threats.bolts).toHaveLength(0);
});

test('standing in a pressure lane takes a single player hit, not damage to a property', () => {
  const { game, fight, unit } = encounter();
  const propertyHealth = game.map.objectives.map((lot) => lot.hp);
  fight.step(STEP, idle);
  expect(unit.threat).toBeDefined();
  advance(fight, 1.62);
  expect(game.player.hp).toBe(89);
  expect(game.map.objectives.map((lot) => lot.hp)).toEqual(propertyHealth);
  expect(game.events.filter((event) => event.kind === 'volley')).toHaveLength(1);
});

test('a nonlethal burst and hard shove move the shooter and its rails without stopping the volley', () => {
  const { game, fight, unit } = encounter();
  fight.step(STEP, idle);
  const mark = unit.threat!;
  expect(mark).toBeDefined();
  const originalX = mark.from.x;
  game.player.x = -2; // Close the distance after the shooter commits to its volley.
  fight.step(STEP, { ...idle, burst: true, pulse: true });
  expect(unit.hp).toBeGreaterThan(0);
  expect(unit.hp).toBeLessThan(unit.capacity - 14);
  expect(unit.threat).toBe(mark);
  advance(fight, 0.38);
  expect(unit.threat).toBe(mark);
  expect(mark.from.x).toBeCloseTo(unit.x);
  expect(mark.from.x).toBeLessThan(originalX - 0.6);
  for (let n = 0; n < 20 && unit.threat; n++) fight.step(STEP, idle);
  expect(unit.threat).toBeUndefined();
  expect(game.events.find((event) => event.kind === 'volley')?.at).toEqual(mark.from);
  expect(fight.threats.bolts).toHaveLength(3);
  expect(fight.threats.bolts.every((bolt) => bolt.x === mark.from.x && bolt.z === mark.from.z)).toBe(
    true,
  );
});

test('destroying a shooter during the charge cancels and frees the volley slot', () => {
  const { game, fight, unit } = encounter();
  fight.step(STEP, idle);
  expect(unit.threat).toBeDefined();
  fight.sideHit(unit, 1000);
  advance(fight, 1.2);
  expect(fight.enemies).toHaveLength(0);
  expect(fight.threats.bolts).toHaveLength(0);
  expect(game.events.some((event) => event.kind === 'volley')).toBe(false);
  expect(fight.threats.ready(3)).toBe(true);
});

test('a full-size wave-one hauler charges one ranged lane; escort haulers never do', () => {
  const { game, fight, unit } = encounter(1, 'sludge');
  game.player.x = -0.5;
  unit.escort = true;
  fight.step(STEP, idle);
  expect(unit.threat).toBeUndefined();
  unit.escort = false;
  fight.step(STEP, idle);
  expect(unit.threat?.rays).toHaveLength(1);
  expect(unit.threat?.rays[0].length).toBeCloseTo(8);
  expect(unit.threat?.duration).toBeCloseTo(0.65);
  expect(unit.threat!.rays[0].length).toBeLessThan(threatPattern('dozer', 2)!.travel);
  advance(fight, 1.5);
  expect(game.player.hp).toBe(94);
  expect(threatPattern('sludge', 2)).toEqual(threatPattern('sludge', 1));
});

test('dozers add lanes later and replicators mark a seven-spoke pattern', () => {
  const { fight, unit } = encounter(7, 'replicator');
  fight.step(STEP, idle);
  expect(unit.threat?.rays).toHaveLength(7);
  const [a, b] = unit.threat!.rays;
  expect(a.dx * b.dx + a.dz * b.dz).toBeCloseTo(Math.cos((Math.PI * 2) / 7));
  expect(threatPattern('dozer', 6)?.offsets).toHaveLength(5);
  expect(threatPattern('dozer', 1)).toBeUndefined();
});

test('each ray stops at terrain, including walls added after the warning', () => {
  const from = { x: -3.5, z: -0.5 };
  const at = { x: 1.5, z: -0.5 };
  const wall = cellAt(-0.5, -0.5);
  let barrier = true;
  const blocked = (cell: number) => barrier && cell === wall;
  const fire = new ThreatRack();
  const pattern = threatPattern('dozer', 2)!;
  const warning = fire.arm(1, from, at, pattern, blocked)!;
  expect(warning.rays[1].length).toBeCloseTo(2.5);
  expect(fire.ready(3)).toBe(false);
  fire.clear();
  barrier = false;
  const old = fire.arm(2, from, at, pattern, blocked)!;
  expect(old.rays[1].length).toBeGreaterThan(6);
  fire.fire(2, old, pattern);
  barrier = true;
  let hits = 0;
  fire.step(5, at, blocked, () => hits++);
  expect(hits).toBe(0);
  expect(fire.bolts).toHaveLength(0);
  expect(fire.ready(MAX_THREAT_BOLTS + 1)).toBe(false);
});

test('knockback still updates wall clipping in the final committed window', () => {
  const old = { x: -3.5, z: -0.5 };
  const shoved = { x: -3.5, z: 0.5 };
  const player = { x: 1.5, z: 0.5 };
  const wall = cellAt(-0.5, 0.5);
  const blocked = (cell: number) => cell === wall;
  const fire = new ThreatRack();
  const pattern = threatPattern('dozer', 2)!;
  const fan = fire.arm(1, old, { ...player, z: old.z }, pattern, blocked)!;
  expect(fan.rays[1].length).toBeGreaterThan(6);
  fire.track(fan, shoved, { ...player, z: 2 }, pattern, 0.16, STEP, blocked);
  expect(fan.heading).toBe(0);
  expect(fan.from).toEqual(shoved);
  expect(fan.rays[1].length).toBeCloseTo(2.5);
  fire.fire(1, fan, pattern);
  let hits = 0;
  fire.step(3, player, blocked, () => hits++);
  expect(hits).toBe(0);
});

test('fight reset clears both active bolts and any reserved windup', () => {
  const { game, fight, unit } = encounter();
  fight.step(STEP, idle);
  expect(unit.threat).toBeDefined();
  expect(fight.threats.ready(3)).toBe(false);
  advance(fight, 0.45);
  expect(fight.threats.bolts).toHaveLength(3);
  fight.clear();
  expect(fight.threats.bolts).toHaveLength(0);
  expect(fight.threats.ready(7)).toBe(true);
  expect(game.player.hp).toBe(100);
});

function crossfireLane(z = -0.5) {
  const { game, unit, fight } = encounter();
  unit.z = z;
  game.phase = 'combat';
  game.events.length = 0;
  const aim = { x: 3.5, z: unit.z };
  Object.assign(game.player, aim);
  const rack = fight.threats;

  function fire(kind: 'dozer' | 'developer' | 'replicator' = 'dozer', wave = 7, owner = unit.id) {
    const pattern = threatPattern(kind, wave)!;
    const fan = rack.arm(owner, unit, aim, pattern, game.blocked)!;
    // Isolate the center ray without bypassing the bolt pool or terrain clip.
    for (const ray of fan.rays) if (ray.dz !== 0) ray.length = 0;
    rack.fire(owner, fan, pattern);
    expect(rack.bolts).toHaveLength(1);
    return rack.bolts[0];
  }

  function bot(x: number, kind: typeof unit.kind = 'clerk') {
    fight['spawn'](kind, { x, z: unit.z });
    const target = fight.enemies.at(-1)!;
    target.hp = 20;
    return target;
  }

  function sweep() {
    let hits = 0;
    let grazes = 0;
    rack.step(
      1,
      game.player,
      game.blocked,
      () => hits++,
      () => grazes++,
    );
    expect(rack.bolts).toHaveLength(0);
    return { hits, grazes };
  }
  return { game, fight, rack, unit, fire, bot, sweep };
}

test('a bank spends the rest of the tick on its locked second leg', () => {
  const { rack, unit } = crossfireLane();
  const to = { x: 0.5, z: 3.5 };
  rack.shoot(unit, unit, to, 12, 10, { x: 0.5, z: -0.5 });
  const player = { ...to };
  to.x = 5;
  let damage = 0;
  const hit = (amount: number) => (damage += amount);
  rack.step(0.5, player, () => false, hit);
  expect(rack.bolts[0].z).toBeCloseTo(0.5);
  expect(damage).toBe(0);
  rack.step(0.3, player, () => false, hit);
  expect(damage).toBe(12);
  expect(rack.bolts).toHaveLength(0);
});

test('freight entering the second leg clips interception to the remaining tick', () => {
  const { rack, unit } = crossfireLane();
  const to = { x: 0.5, z: 3.5 };
  rack.shoot(unit, unit, to, 12, 8, { x: 0.5, z: -0.5 });
  rack.covers = [
    {
      id: 1,
      kind: 'car',
      previous: { minX: 3.4, maxX: 3.6, minZ: 1.5, maxZ: 2 },
      current: { minX: -0.6, maxX: -0.4, minZ: 1.5, maxZ: 2 },
    },
  ];
  const travel: number[] = [];
  rack.intercept = (bolt) => {
    travel.push(bolt.travel!);
    return false;
  };
  let hits = 0;
  rack.step(
    1,
    to,
    () => false,
    () => hits++,
  );
  expect(travel[0]).toBeCloseTo(4);
  expect(travel[1]).toBeCloseTo(2);
  expect(hits).toBe(0);
  expect(rack.bolts).toHaveLength(0);
});

test('faster rounds of the same mass impart more momentum without changing damage', () => {
  const { rack, unit, game } = crossfireLane();
  const impact: number[] = [];
  for (const speed of [8, 16]) {
    rack.shoot(unit, unit, game.player, 12, speed);
    rack.step(1, game.player, game.blocked, (damage, dx, dz, push) => {
      expect(damage).toBe(12);
      expect(dx).toBeCloseTo(1);
      expect(dz).toBeCloseTo(0);
      impact.push(push);
    });
  }
  expect(impact[0]).toBeGreaterThan(0);
  expect(impact[1]).toBeCloseTo(impact[0] * 2);
});

test('a returned bank keeps the shooter but loses the turn and can still be intercepted', () => {
  const { rack, unit, game } = crossfireLane();
  const player = { x: unit.x + 1, z: unit.z };
  rack.shoot(unit, unit, game.player, 12, 8, player);
  rack.startCounterjet(-1, 0);
  expect(rack.sweepCounterjet(STEP, player, game.blocked, game.events, true)).toBe(0);
  expect(rack.sweepCounterjet(STEP, player, game.blocked, game.events, true)).toBe(1);
  expect(rack.bolts[0]).toMatchObject({ ownerId: unit.id, dx: -1, returned: true });
  rack.intercept = (bolt) => bolt.returned === true && bolt.travel === 2;
  let hits = 0;
  rack.step(
    0.25,
    player,
    () => false,
    () => hits++,
  );
  expect(hits).toBe(0);
  expect(rack.bolts).toHaveLength(0);
});

test('removing a shot twice cannot consume another shot or leave a pooled bank', () => {
  const { rack, unit, game } = crossfireLane();
  rack.shoot(unit, unit, game.player, 12, 8, { x: 0.5, z: 2 });
  const first = rack.bolts[0];
  rack.shoot(unit, unit, game.player, 3, 8);
  rack.removeBolt(first);
  rack.removeBolt(first);
  rack.shoot(unit, unit, game.player, 5, 8);
  let damage = 0;
  rack.step(
    1,
    game.player,
    () => false,
    (hit) => (damage += hit),
  );
  expect(damage).toBe(8);
  expect(rack.bolts).toHaveLength(0);
});

test.each([true, false])('hull entry beats nearest center, then lowest ID (reverse=%s)', (reverse) => {
  const { fire, bot, fight, sweep, game } = crossfireLane();
  const near = bot(-0.5, 'courier');
  const first = bot(-0.45, 'sludge');
  const twin = bot(-0.45, 'sludge');
  if (reverse) fight.enemies.reverse();
  game.survivors.rank.rust = 4;
  const tile = game.map.tiles[cellAt(first.x, first.z)];
  tile.dirt = 0.5;
  tile.wet = 0;
  fire();
  expect(sweep()).toEqual({ hits: 0, grazes: 0 });
  expect([near.hp, first.hp, twin.hp]).toEqual([20, 8, 20]);
  expect(first.wet).toBe(0);
  expect(first.corrosion ?? 0).toBe(0);
  expect(first.directHit).toBeUndefined();
  expect([tile.dirt, tile.wet]).toEqual([0.5, 0]);
  expect(game.events.map((e) => e.kind)).toEqual(['clack']);
});

test.each([0, 2])('player wins first contact, including a start-inside tie at %i', (offset) => {
  const { game, fire, bot, sweep, unit } = crossfireLane();
  game.player.x = unit.x;
  const target = bot(unit.x + offset);
  fire();
  expect(sweep()).toEqual({ hits: 1, grazes: 0 });
  expect(target.hp).toBe(20);
});

test('a stopped bolt cannot graze a gliding mech beyond its victim', () => {
  const { game, fight, fire, bot, rack } = crossfireLane();
  Object.assign(game.player, { gliding: true, pulseCooldown: 5, z: 0.1 });
  const escort = bot(-1, 'courier');
  fire('dozer', 2);
  fight.step(0.9, idle);
  expect(escort.hp).toBe(9);
  expect(game.player.pulseCooldown).toBe(5);
  expect(game.events.some((e) => e.kind === 'graze')).toBe(false);
  rack.clear();
  fight.enemies.length = 0;
  fire('dozer', 2);
  fight.step(0.9, idle);
  expect(game.player.pulseCooldown).toBe(4.75);
});

test('an in-flight Dozer shot still hits after the shooter is destroyed', () => {
  const { fight, unit, fire, bot, sweep } = crossfireLane();
  const escort = bot(0);
  fire();
  unit.hp = 0;
  fight.step(STEP, idle);
  expect(fight.enemies).not.toContain(unit);
  expect(sweep().hits).toBe(0);
  expect(escort.hp).toBe(8);
});

test.each(['developer', 'replicator'] as const)('pooled %s fire passes through escorts', (kind) => {
  const { fire, bot, sweep, unit, rack } = crossfireLane();
  unit.kind = 'clerk';
  bot(-3).hp = 0;
  const protectedBots = [
    unit,
    bot(-2, 'drone'),
    bot(-1, 'market'),
    bot(0, 'inspector'),
    bot(1, 'dozer'),
  ];
  const before = protectedBots.map((b) => b.hp);
  const escort = bot(2);
  const original = fire();
  expect(sweep().hits).toBe(0);
  expect(escort.hp).toBe(8);
  expect(protectedBots.map((b) => b.hp)).toEqual(before);
  rack.clear();
  const reused = fire(kind, 7, 16);
  expect(reused).toBe(original);
  expect(reused.ownerId).toBe(16);
  expect(reused.crossfire).toBe(false);
  expect(sweep().hits).toBe(1);
  expect(escort.hp).toBe(8);
});

test('a late wall or guard absorbs the bolt before an escort', () => {
  const { game, fire, bot, sweep, rack } = crossfireLane();
  const escort = bot(1);
  fire();
  const cell = game.map.tiles[cellAt(0, -0.5)];
  cell.solid = true;
  expect(sweep()).toEqual({ hits: 0, grazes: 0 });
  cell.solid = false;
  rack.clear();
  fire();
  game.player.x = -1;
  rack.startCounterjet(-1, 0);
  expect(rack.sweepCounterjet(3 * STEP, game.player, game.blocked, game.events)).toBe(0);
  game.player.x += 3;
  expect(rack.sweepCounterjet(STEP, game.player, game.blocked, game.events)).toBe(1);
  expect(rack.bolts).toHaveLength(0);
  expect(escort.hp).toBe(20);
});

test('a pooled volley reports all three interceptions but only one perfect step', () => {
  const { game, unit, rack } = crossfireLane();
  const pattern = threatPattern('dozer', 2)!;
  const sweep = () => rack.sweepCounterjet(STEP, game.player, game.blocked, game.events);
  game.player.x = unit.x + 1.4;
  function volley() {
    const fan = rack.arm(unit.id, unit, game.player, pattern, game.blocked)!;
    rack.fire(unit.id, fan, pattern);
    expect(rack.bolts).toHaveLength(3);
    rack.startCounterjet(-1, 0);
    expect(rack.perfectThisStep).toBe(false);
    expect(sweep()).toBe(0);
    expect(sweep()).toBe(3);
    expect(rack.perfectThisStep).toBe(true);
    expect(rack.bolts).toHaveLength(0);
  }
  volley();
  expect(sweep()).toBe(0);
  expect(rack.perfectThisStep).toBe(false);
  rack.clear();
  volley();
  rack.clear();
  expect(rack.perfectThisStep).toBe(false);
  expect(sweep()).toBe(0);
});

test('a corner screens a glancing hull without blocking the next open target', () => {
  const { game, fire, bot, sweep } = crossfireLane(-0.05);
  const screened = bot(0.05);
  screened.z = 0.15;
  const exposed = bot(1);
  game.map.tiles[cellAt(-0.5, 0.5)].solid = true;
  fire();
  expect(sweep().hits).toBe(0);
  expect([screened.hp, exposed.hp]).toEqual([20, 8]);
});

test.each([2, 6])('every lane of the wave %i Dozer volley can strike a different bot', (wave) => {
  const { game, unit, rack, bot, sweep } = crossfireLane();
  const pattern = threatPattern('dozer', wave)!;
  const fan = rack.arm(unit.id, unit, game.player, pattern, game.blocked)!;
  const targets = fan.rays.map(({ dx, dz }) => {
    const target = bot(unit.x + 3 * dx);
    target.z += 3 * dz;
    return target;
  });
  rack.fire(unit.id, fan, pattern);
  expect(rack.bolts).toHaveLength(wave === 2 ? 3 : 5);
  expect(sweep()).toEqual({ hits: 0, grazes: 0 });
  for (const target of targets) expect(target.hp).toBe(wave === 2 ? 9 : 8);
});

test.each([true, false])('crossfire wreck pays once without Echo; live mark=%s', (marked) => {
  const { game, fight, fire, bot } = crossfireLane();
  game.survivors.rank.echo = 3;
  const victim = bot(-3.4);
  victim.hp = 10;
  victim.directHit = marked ? 0.2 : 0;
  game.player.x = -2;
  const points = game.points;
  fire();
  advance(fight, 0.12);
  expect(game.disabled).toBe(1);
  expect(game.points - points).toBe(2);
  expect(game.streak.count).toBe(Number(marked));
  expect(game.survivors.drops).toHaveLength(1);
  expect(game.survivors.drops[0]).toMatchObject({ kind: 'xp', value: 1 });
  expect(game.events.filter((e) => e.kind === 'shutdown')).toHaveLength(1);
  expect(game.events.some((e) => e.kind === 'echo')).toBe(false);
  expect(game.player.hp).toBe(100);
});

test('a late hauler locks aim then grows a narrow jet rather than throwing a projectile', () => {
  const { fight, unit, game } = encounter(8, 'sludge');
  fight.step(STEP, idle);
  const mark = unit.threat!;
  expect(mark.rays).toHaveLength(1);
  advance(fight, 0.5);
  expect(fight.threats.flameJet).toBeUndefined();
  const heading = mark.heading;
  game.player.z += 1.2;
  for (let i = 0; i < 10 && !fight.threats.flameJet; i++) fight.step(STEP, idle);
  expect(mark.heading).toBe(heading);
  const jet = fight.threats.flameJet!;
  expect(jet.length).toBe(0);
  advance(fight, 0.1);
  expect(jet.length).toBeGreaterThan(2);
  expect(jet.length).toBeLessThan(4);
  expect(fight.threats.bolts).toHaveLength(0);
  advance(fight, 0.5);
  expect(jet.length).toBeCloseTo(8);
  expect(game.player.hp).toBe(100);
  advance(fight, 0.0333);
  expect(fight.threats.flameJet).toBeUndefined();
});

test('hauler can charge at six tiles; jet damage waits for the front and cannot stack', () => {
  const { fight, unit, game } = encounter(8, 'sludge');
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  game.player.x = unit.x + 6;
  fight.step(STEP, idle);
  expect(unit.threat?.duration).toBeCloseTo(0.65);
  advance(fight, 0.65 + 0.2);
  expect(game.player.hp).toBe(100);
  advance(fight, 0.1);
  expect(game.player.hp).toBe(94);
  game.player.hurt = 0;
  advance(fight, 0.2);
  expect(game.player.hp).toBe(94);
});

test('a wall introduced after the charge blocks the real jet, not just its drawing', () => {
  const rack = new ThreatRack();
  const from = { x: -3.5, z: 0.5 };
  const at = { x: 1.5, z: 0.5 };
  const pattern = threatPattern('sludge', 1)!;
  rack.fire(1, rack.arm(1, from, at, pattern, () => false)!, pattern, from);
  const wall = cellAt(-0.5, 0.5);
  let damage = 0;
  rack.step(
    0.4,
    at,
    (i) => i === wall,
    (d) => (damage += d),
  );
  expect(damage).toBe(0);
  expect(rack.flameJet?.length).toBeCloseTo(2.5);
  rack.step(
    HAULER_JET_SECONDS,
    at,
    () => false,
    () => {},
  );
  expect(rack.flameJet).toBeUndefined();
});

test('dead haulers leave no fire, and killing a firing hauler cuts the jet immediately', () => {
  for (const firing of [false, true]) {
    const { fight, unit, game } = encounter(3, 'sludge');
    if (firing) {
      fight.step(STEP, idle);
      advance(fight, 0.7);
      expect(fight.threats.flameJet).toBeDefined();
    }
    unit.hp = 0;
    Object.assign(game.player, idle.aim);
    fight.step(STEP, idle);
    expect(fight.threats.flameJet).toBeUndefined();
    expect(fight.enemies).toHaveLength(0);
    advance(fight, 3.2);
    expect(game.player.hp).toBe(100);
  }
});

test('packed haulers stop at their first open firing position and hold it between volleys', () => {
  for (const short of [false, true]) {
    const { game, fight, unit } = encounter(8, 'sludge', short);
    for (const tile of game.map.tiles) tile.solid = false;
    game.scenery.impact({ x: 0, z: 0 }, 64, 250);
    game.player.x = unit.x + 9;
    unit.packed = true;
    const origin = unit.x;
    for (let i = 0; i < 180 && !unit.threat; i++) fight.step(STEP, idle);
    expect(unit.x).toBeGreaterThan(origin);
    expect(unit.threat?.duration).toBeCloseTo(0.65);
    expect(game.player.x - unit.x).toBeGreaterThan(7.5);
    advance(fight, 2.6);
    expect(game.player.x - unit.x).toBeGreaterThan(7.35);
  }
});

test('five stationary haulers rotate through the shared volley slot over ten seconds', () => {
  const { game, fight, unit } = encounter(3, 'sludge');
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  game.player.x = unit.x + 6;
  for (const offset of [-3, -1.5, 1.5, 3]) {
    fight.enemies.push({ ...unit, id: unit.id + fight.enemies.length, z: unit.z + offset });
  }
  advance(fight, 10);
  const shots = game.events.filter((event) => event.kind === 'volley');
  for (const tank of fight.enemies) {
    expect(shots.filter(({ at }) => at.z === tank.z).length).toBeGreaterThanOrEqual(2);
  }
});

test('three packed haulers each fire down an open diagonal before the first can repeat', () => {
  const { game, fight, unit } = encounter(3, 'sludge');
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(game.player, { x: unit.x + 4, z: unit.z + 5 });
  unit.packed = true;
  for (const side of [-1, 1]) {
    fight.enemies.push({ ...unit, id: unit.id + side + 2, x: unit.x + side, z: unit.z - side });
  }

  const shooters = new Set<number>();
  for (let i = 0; i < 3 / STEP; i++) {
    // Fight-only steps bypass the player's invulnerability clock in Game.movePlayer.
    game.player.hurt = Math.max(0, game.player.hurt - STEP);
    fight.step(STEP, idle);
    for (const tank of fight.enemies) {
      if (fight.threats.firingFlame(tank.id)) shooters.add(tank.id);
    }
  }
  expect(shooters.size).toBe(3);
  expect(game.player.hp).toBe(82);
});

test('the real hose holds back the flame and the jet advances again when the hose stops', () => {
  const { game, fight, unit } = encounter(8, 'sludge');
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  game.player.x = unit.x + 6;
  game.player.nozzle = 'narrow';
  game.player.aim = { x: unit.x, z: unit.z };
  fight.step(STEP, idle);
  advance(fight, 0.4);
  // Release before the in-flight tail kills the hauler and cuts its flame.
  for (let i = 0; i < 30; i++) fight.step(STEP, { ...idle, spray: true });
  const blockedLength = fight.threats.flameJet!.length;
  expect(game.player.hp).toBe(100);
  expect(fight.threats.flameJet?.clash).toBeDefined();
  expect(blockedLength).toBeLessThan(3);
  advance(fight, 0.11);
  expect(fight.threats.flameJet?.clash).toBeDefined();
  advance(fight, 0.11);
  expect(fight.threats.flameJet!.length).toBeGreaterThan(blockedLength + 1);
  expect(fight.threats.flameJet?.clash).toBeUndefined();
});

test('a missed hose or one isolated by adjacent cover does not quench the flame', () => {
  const from = { x: -3.5, z: 0.94 };
  const at = { x: 1.5, z: 0.94 };
  const pattern = threatPattern('sludge', 1)!;
  for (const { z, wall } of [
    { z: 2, wall: false },
    { z: 1.05, wall: true },
  ]) {
    const rack = new ThreatRack();
    const blocked = (i: number) => wall && i === cellAt(-0.5, 1.05);
    rack.fire(1, rack.arm(1, from, at, pattern, blocked)!, pattern, from);
    let hurt = 0;
    rack.step(0.35, at, blocked, (d) => (hurt += d), undefined, [
      { from: { x: -0.02, z }, at: { x: -0.98, z }, width: 0.2 },
    ]);
    expect(rack.flameJet?.clash).toBeUndefined();
    expect(hurt).toBe(6);
  }
});

function flameCrossing(z: number, x = 6.15) {
  const game = new Game();
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  const fight = new Fight(game);
  const p = game.player;
  Object.assign(p, { x: 0.5, z: 0.5, aim: { x: 11.5, z: 0.5 }, nozzle: 'rotary' });
  const spray = { ...idle, aim: p.aim, spray: true };
  const pattern = threatPattern('sludge', 1)!;
  const rack = fight.threats;
  function fire() {
    const fan = rack.arm(1, { x, z }, { x: x - 1, z }, pattern, game.blocked)!;
    rack.fire(1, fan, pattern);
  }
  return { fight, rack, p, fire, spray };
}

test('flame meets a rotor bend, not the empty line between the source and the tip', () => {
  // The flame crosses the outer curve after six tiles of travel, away from the straight centerline.
  for (const z of [1.97, 0.5]) {
    const { fight, rack, fire, spray } = flameCrossing(z);
    for (let i = 0; i < 24; i++) fight.step(STEP, spray);
    fire();
    fight.step(STEP, spray);
    expect(rack.flameJet!.clash !== undefined).toBe(z === 1.97);
    advance(fight, 0.2);
    expect(rack.flameJet!.clash).toBeUndefined();
  }
});

test('flame needs a paid open lane after Pulse and Counterjet have taken priority', () => {
  for (const mode of ['pulse', 'burst', 'dry', 'hammer', 'paid']) {
    const { fight, rack, p, fire, spray } = flameCrossing(0.5, 2.2);
    p.nozzle = mode === 'hammer' ? 'hammer' : 'narrow';
    if (mode === 'hammer') for (let i = 0; i < 12; i++) fight.step(STEP, spray);
    if (mode === 'pulse') p.water = 8;
    if (mode === 'dry') p.water = 0;
    if (mode === 'paid') p.water = 0.01;
    fire();
    fight.step(STEP, { ...spray, pulse: mode === 'pulse', burst: mode === 'burst' });
    expect(rack.flameJet!.clash !== undefined).toBe(mode === 'paid');
  }
});

test('a short clipped tail still quenches flame, but a zero-length segment cannot', () => {
  for (const length of [0, 0.04]) {
    const { rack, fire, p } = flameCrossing(0.5, 2.2);
    fire();
    const from = { x: 1.4, z: 0.5 - length / 2 };
    const at = { x: 1.4, z: 0.5 + length / 2 };
    rack.step(
      STEP,
      p,
      () => false,
      () => {},
      undefined,
      [{ from, at, width: 0.32 }],
    );
    expect(rack.flameJet!.clash !== undefined).toBe(length > 0);
  }
});
