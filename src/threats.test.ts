import { expect, test } from 'bun:test';
import { BURST_SECONDS, Fight } from './fight';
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
  // Start charging before the much faster shooter acquires us.
  fight.enemies.pop();
  for (let i = 0; i < Math.ceil(BURST_SECONDS / STEP); i++) fight.step(STEP, { ...idle, burst: true });
  fight.enemies.push(unit);
  fight.step(STEP, { ...idle, burst: true });
  const mark = unit.threat!;
  expect(mark).toBeDefined();
  const originalX = mark.from.x;
  game.player.x = -2; // Close the distance after the shooter commits to its volley.
  fight.step(STEP, { ...idle, releaseBurst: true, pulse: true });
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
  expect(warning.rays[1].length).toBeLessThan(2.5);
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
  expect(fan.rays[1].length).toBeLessThan(2.5);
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
  expect(rack.flameJet?.length).toBeLessThan(2.5);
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

test('the real hose holds back the flame and the jet advances again when the hose stops', () => {
  const { game, fight, unit } = encounter(8, 'sludge');
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  game.player.x = unit.x + 6;
  game.player.nozzle = 'narrow';
  game.player.aim = { x: unit.x, z: unit.z };
  fight.step(STEP, idle);
  advance(fight, 0.4);
  for (let i = 0; i < 35; i++) fight.step(STEP, { ...idle, spray: true });
  const blockedLength = fight.threats.flameJet!.length;
  expect(game.player.hp).toBe(100);
  expect(fight.threats.flameJet?.clash).toBeDefined();
  expect(blockedLength).toBeLessThan(3);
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
