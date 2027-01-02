import { expect, test } from 'bun:test';
import { idle } from '../../scripts/qa-drive';
import { Game, STEP } from '../game';
import type { Input } from '../model';
import {
  CRANE_PART_RADIUS,
  SpiderCrane,
  STRAIGHT_HALF_WIDTH,
  SWEEP_PUSH,
  SWEEP_REACH,
  type SpiderCranePhase,
} from '../spider-crane';
import { makeMap } from '../world';

function duel() {
  const game = new Game(false);
  game.wave = 19;
  game.map = makeMap('spillway');
  game.phase = 'combat';
  Object.assign(game.player, { x: 0.5, z: 7.5, hp: 100, water: 100, tank: 100 });
  const boss = new SpiderCrane(game);
  game.receiver = boss;
  return { game, boss };
}

function advance(boss: SpiderCrane, ticks: number) {
  for (let i = 0; i < ticks; i++) {
    boss.beforeMove();
    boss.step();
  }
}

function until(boss: SpiderCrane, phase: SpiderCranePhase, limit = 2000) {
  for (let i = 0; i < limit; i++) {
    if (boss.phase === phase) return;
    boss.beforeMove();
    boss.step();
  }
  throw new Error(`unreachable ${phase} at tick ${boss.ageTicks}`);
}

function untilActive(boss: SpiderCrane, id: 1 | 2 | 3, limit = 2000) {
  for (let i = 0; i < limit; i++) {
    if (boss.phase === 'exposed' && boss.active?.id === id) return;
    boss.beforeMove();
    boss.step();
  }
  throw new Error(`part ${id} never exposed at tick ${boss.ageTicks}`);
}

// Avoid the opening straight slam so later phases start from full health.
function passStraight(game: Game, boss: SpiderCrane) {
  until(boss, 'straightWarn');
  game.player.x = 4.5;
  game.player.z = 6.5;
  until(boss, 'exposed');
}

function passExposed(boss: SpiderCrane) {
  advance(boss, 210);
}

function toSweep(game: Game, boss: SpiderCrane) {
  passStraight(game, boss);
  Object.assign(game.player, { x: 0.5, z: 4.5 });
  passExposed(boss);
  until(boss, 'sweepWarn');
}

test('spawns a three-part spider crane over the spillway junction', () => {
  const { game, boss } = duel();
  expect(boss.phase).toBe('ready');
  expect(boss.done).toBe(false);
  expect(boss.couplings).toHaveLength(3);
  expect(boss.couplings.map((part) => part.id)).toEqual([1, 2, 3]);
  for (const part of boss.couplings) {
    expect(part.radius).toBe(CRANE_PART_RADIUS);
    expect(part.hp).toBe(72.6);
    expect(part.maxHp).toBe(72.6);
  }
  expect(boss.couplings[0]).toMatchObject({ x: 0.5, z: 2.15 });
  expect(boss.couplings[1]).toMatchObject({ x: -1.15, z: 0.5 });
  expect(boss.couplings[2]).toMatchObject({ x: 2.15, z: 0.5 });
  expect(game.receiver).toBe(boss);
});

test('direct crane jump starts the spillway encounter in prep', () => {
  const game = new Game(false, undefined, false, 1, 'crane');
  expect(game.wave).toBe(19);
  expect(game.map.district).toBe('spillway');
  expect(game.phase).toBe('prep');
  expect(game.timer).toBe(20);
  expect(game.dispatch).toBeUndefined();
  expect(game.yokai).toBeUndefined();
  expect(game.player).toMatchObject({
    x: game.map.start.x,
    z: game.map.start.z,
    hp: game.rules.player.mech.hp,
    water: game.rules.player.mech.tank,
    tank: game.rules.player.mech.tank,
  });
  expect(game.receiver).toBeInstanceOf(SpiderCrane);
  const boss = game.receiver!;
  expect(boss.phase).toBe('ready');
  expect(boss.done).toBe(false);
  expect(boss.couplings).toHaveLength(3);
  game.skip();
  expect(game.phase).toBe('combat');
  game.step(STEP, idle as Input);
  expect(game.receiver).toBe(boss);
  expect(boss.ageTicks).toBe(1);
});

test('straight slam telegraphs and locks its lane before striking', () => {
  const { game, boss } = duel();
  until(boss, 'straightWarn');
  expect(boss.heading).toEqual({ x: 0, z: 1 });
  expect(boss.winding).toBe(true);
  expect(boss.active).toBeUndefined();
  advance(boss, 47);
  expect(boss.phase).toBe('straightWarn');
  expect(game.player.hp).toBe(100);
  advance(boss, 1);
  expect(boss.phase).toBe('straightStrike');
  expect(game.player.hp).toBe(82);
});

test('stepping out of the straight lane during the telegraph dodges the slam', () => {
  const { game, boss } = duel();
  until(boss, 'straightWarn');
  game.player.x = 0.5 + STRAIGHT_HALF_WIDTH + 0.8;
  until(boss, 'straightStrike');
  expect(game.player.hp).toBe(100);
  until(boss, 'exposed');
  expect(boss.active?.id).toBe(1);
});

test('straight slam damages the mech, defenses and property in its lane, then exposes the winch', () => {
  const { game, boss } = duel();
  const lot = { x: 0.5, z: 6.5, w: 3, d: 3, style: 0, name: 'Lane house', hp: 150, capacity: 150 };
  game.map.objectives.push(lot);
  game.deployables.push({ x: 0.5, z: 4.5, kind: 'barrier', hp: 100, capacity: 100 });
  until(boss, 'straightStrike');
  expect(game.player.hp).toBe(82);
  expect(lot.hp).toBe(142);
  expect(game.deployables[0].hp).toBe(45);
  until(boss, 'exposed');
  const face = boss.active;
  expect(face?.id).toBe(1);
  expect(face && Math.hypot(face.x - 0.5, face.z - 2.15)).toBeCloseTo(0);
  expect(boss.damage(face!, 100)).toBeCloseTo(72.6);
  expect(boss.breakOrder).toEqual([1]);
  expect(boss.phase).toBe('stagger');
});

test('sweep telegraphs a wide arc and damages plus knocks back targets in it', () => {
  const { game, boss } = duel();
  toSweep(game, boss);
  expect(boss.heading).toEqual({ x: 0, z: 1 });
  expect(boss.active).toBeUndefined();
  const lot = { x: 0.5, z: 5.5, w: 3, d: 3, style: 0, name: 'Arc house', hp: 150, capacity: 150 };
  game.map.objectives.push(lot);
  game.deployables.push({ x: 2.5, z: 2.5, kind: 'barrier', hp: 100, capacity: 100 });
  const before = { x: game.player.x, z: game.player.z };
  until(boss, 'sweepStrike');
  advance(boss, 24);
  expect(game.player.hp).toBe(86);
  expect(game.player.z).toBeGreaterThan(before.z + SWEEP_PUSH * 0.5);
  expect(lot.hp).toBe(144);
  expect(game.deployables[0].hp).toBe(60);
  until(boss, 'exposed');
  expect(boss.active?.id).toBe(2);
});

test('retreating beyond the sweep radius during the telegraph dodges it', () => {
  const { game, boss } = duel();
  toSweep(game, boss);
  Object.assign(game.player, { x: 0.5, z: 0.5 + SWEEP_REACH + 2 });
  until(boss, 'sweepStrike');
  advance(boss, 24);
  expect(game.player.hp).toBe(100);
  until(boss, 'exposed');
  expect(boss.active?.id).toBe(2);
});

test('breaks alternate cargo, boom and core parts, then shuts down cleanly', () => {
  const { game, boss } = duel();
  until(boss, 'exposed');
  expect(boss.active?.id).toBe(1);
  expect(boss.damage(boss.couplings[1], 100)).toBe(0);
  expect(boss.damage(boss.active!, 100)).toBeCloseTo(72.6);
  expect(boss.breakOrder).toEqual([1]);
  expect(boss.phase).toBe('stagger');
  expect(boss.done).toBe(false);
  untilActive(boss, 2);
  expect(boss.phase).toBe('exposed');
  expect(boss.damage(boss.active!, 100)).toBeCloseTo(72.6);
  expect(boss.breakOrder).toEqual([1, 2]);
  untilActive(boss, 3);
  expect(boss.active?.id).toBe(3);
  expect(boss.damage(boss.active!, 100)).toBeCloseTo(72.6);
  expect(boss.breakOrder).toEqual([1, 2, 3]);
  expect(boss.done).toBe(true);
  expect(boss.phase).toBe('shutdown');
  expect(boss.active).toBeUndefined();
  expect(boss.damage(boss.couplings[2], 100)).toBe(0);
  expect(game.player.hp).toBeLessThanOrEqual(100);
});

test('shutdown clears the campaign encounter for eviction without a softlock', () => {
  const game = new Game(true);
  game.wave = 19;
  game.map = makeMap('spillway');
  game.phase = 'combat';
  game.timer = 0;
  game.player.x = 0.5;
  game.player.z = 10.5;
  game.receiver = new SpiderCrane(game);
  let guard = 0;
  while (game.phase === 'combat' && guard++ < 4000) {
    const boss = game.receiver!;
    if (boss.active) boss.damage(boss.active, 1000);
    game.step(STEP, idle as Input);
  }
  expect(guard).toBeLessThan(4000);
  const endPhase: string = game.phase;
  expect(endPhase).toBe('eviction');
  expect(game.evicted).toBe(true);
  expect(game.receiver).toBeUndefined();
  expect(game.disabled).toBe(1);
  expect(game.score.defense).toBeGreaterThanOrEqual(500);
  // The post-boss timer is a presentation window, never a blocked combat loop.
  for (let i = 0; i < 300; i++) game.step(STEP, idle as Input);
  const summaryPhase: string = game.phase;
  expect(summaryPhase).toBe('summary');
});
