import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { MAX_THREAT_BOLTS, ThreatRack, threatPattern } from './threats';
import { cellAt } from './world';

const idle = { x: 0, z: 0, aim: { x: -3.5, z: -0.5 }, spray: false, burst: false, pulse: false };

function encounter(wave = 2, kind: 'dozer' | 'replicator' | 'sludge' = 'dozer') {
  const game = new Game(true, 23, false);
  game.wave = wave;
  const fight = new Fight(game);
  fight.begin(11, kind);
  while (fight.enemies.length === 0) fight.step(STEP, idle);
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

test('the first dozer locks a visible three-lane attack; stepping off the lanes dodges it', () => {
  const { game, fight, unit } = encounter();
  fight.step(STEP, idle);
  const mark = unit.threat!;
  expect(mark.rays).toHaveLength(3);
  expect(mark.rays[1].dx).toBeCloseTo(1);
  expect(mark.rays[1].dz).toBeCloseTo(0);
  expect(mark.from).toEqual(idle.aim);
  game.player.z = -2.85;
  advance(fight, 0.6);
  expect(unit.threat).toBe(mark);
  expect(fight.threats.bolts).toHaveLength(0);
  advance(fight, 0.3);
  expect(unit.threat).toBeUndefined();
  expect(fight.threats.bolts).toHaveLength(3);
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

test('a water burst cancels the telegraph instead of letting the unit fire on schedule', () => {
  const { game, fight, unit } = encounter();
  fight.step(STEP, idle);
  expect(unit.threat).toBeDefined();
  fight.step(STEP, { ...idle, burst: true });
  expect(unit.hp).toBeLessThan(unit.capacity);
  expect(unit.threat).toBeUndefined();
  advance(fight, 1);
  expect(game.events.find((event) => event.kind === 'volley')).toBeUndefined();
  expect(fight.threats.bolts).toHaveLength(0);
});

test('a full-size wave-one hauler spits one short, low-damage lane; escort haulers never do', () => {
  const { game, fight, unit } = encounter(1, 'sludge');
  game.player.x = -0.5;
  unit.escort = true;
  fight.step(STEP, idle);
  expect(unit.threat).toBeUndefined();
  unit.escort = false;
  fight.step(STEP, idle);
  expect(unit.threat?.rays).toHaveLength(1);
  expect(unit.threat?.rays[0].length).toBeLessThan(4.8);
  advance(fight, 1.5);
  expect(game.player.hp).toBe(94);
  expect(threatPattern('sludge', 2)).toBeUndefined();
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

test('fight reset clears both active bolts and any reserved windup', () => {
  const { game, fight, unit } = encounter();
  fight.step(STEP, idle);
  expect(unit.threat).toBeDefined();
  expect(fight.threats.ready(3)).toBe(false);
  advance(fight, 0.9);
  expect(fight.threats.bolts).toHaveLength(3);
  fight.clear();
  expect(fight.threats.bolts).toHaveLength(0);
  expect(fight.threats.ready(7)).toBe(true);
  expect(game.player.hp).toBe(100);
});
