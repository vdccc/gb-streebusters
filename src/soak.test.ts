import { expect, test } from 'bun:test';
import { Game, STEP } from './game';
import type { EnemyKind, Input } from './model';
import { SOAK_BURST_SECONDS, SOAK_DECAY_SECONDS, SOAK_SECONDS, WET_SECONDS, wetTint } from './soak';

const spray: Input = {
  x: 0,
  z: 0,
  aim: { x: 10, z: 0.5 },
  spray: true,
  pulse: false,
  burst: false,
  refill: false,
};
const idle = { ...spray, spray: false };

function yard(nozzle: 'narrow' | 'wide' = 'narrow') {
  const game = new Game(true, 23);
  game.skip();
  const fight = game['fight'];
  fight.landings.clear();
  fight['local'].clear();
  fight.airdrops.length = 0;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  for (const tile of game.map.tiles) tile.solid = false;
  Object.assign(game.player, { x: 0.5, z: 0.5, nozzle, mutator: 'standard' });
  return game;
}

function bot(game: Game, x: number, z: number, kind: EnemyKind = 'clerk') {
  game['fight']['spawn'](kind, { x, z });
  const unit = game.enemies.at(-1)!;
  Object.assign(unit, { stun: 100, hp: 100, capacity: 100 });
  return unit;
}

function soakTicks(kind: EnemyKind = 'clerk') {
  const game = yard();
  const unit = bot(game, 3.5, 0.5, kind);
  let first = -1;
  let soaked = -1;
  for (let tick = 0; tick < 240; tick++) {
    game.step(STEP, spray);
    if (first < 0 && (unit.soak ?? 0) > 0) {
      first = tick;
      expect(unit.wet).toBe(0);
    }
    if (unit.wet > 0) {
      soaked = tick;
      break;
    }
  }
  expect(first).toBeGreaterThanOrEqual(0);
  expect(soaked).toBeGreaterThan(first);
  return soaked - first + 1;
}

test('spray does not soak on first contact; sustained spray crosses the threshold after its soak time', () => {
  const expected = Math.round(SOAK_SECONDS / STEP);
  const clerk = soakTicks('clerk');
  expect(clerk).toBeGreaterThanOrEqual(expected - 2);
  expect(clerk).toBeLessThanOrEqual(expected + 4);
  expect(soakTicks('permit')).toBeGreaterThan(clerk + 12);
});

test('stopping spray decays unsoaked progress gradually instead of clearing it', () => {
  const game = yard();
  const unit = bot(game, 3.5, 0.5);
  let guard = 0;
  while ((unit.soak ?? 0) < 0.3) {
    game.step(STEP, spray);
    if (++guard > 120) throw Error('spray never landed');
  }
  expect(unit.wet).toBe(0);
  for (let tick = 0; tick < 10; tick++) game.step(STEP, idle);
  const progress = unit.soak ?? 0;
  expect(progress).toBeGreaterThan(0);
  expect(progress).toBeLessThan(1);
  game.step(STEP, idle);
  expect(unit.soak ?? 0).toBeLessThan(progress);
  expect((unit.soak ?? 0) > progress - 0.3).toBe(true);
  for (let tick = 0; tick < 20; tick++) game.step(STEP, idle);
  expect(unit.soak ?? 0).toBeGreaterThan(0);
  expect(unit.wet).toBe(0);
  for (let tick = 0; tick < Math.ceil(SOAK_DECAY_SECONDS / STEP); tick++) game.step(STEP, idle);
  expect(unit.soak ?? 0).toBe(0);
});

test('soaked hulls persist, dry slowly, and are refreshed by re-spray', () => {
  const game = yard();
  const unit = bot(game, 3.5, 0.5);
  let guard = 0;
  while (unit.wet <= 0) {
    game.step(STEP, spray);
    if (++guard > 240) throw Error('spray never soaked');
  }
  for (let tick = 0; tick < 10; tick++) game.step(STEP, idle);
  const soaked = unit.wet;
  expect(soaked).toBeGreaterThan(0.8);
  for (let tick = 0; tick < 30; tick++) game.step(STEP, idle);
  expect(unit.wet).toBeGreaterThan(0);
  expect(unit.wet).toBeLessThan(soaked);
  const before = unit.wet;
  for (let tick = 0; tick < 20; tick++) game.step(STEP, spray);
  expect(unit.wet).toBeGreaterThan(before);
  expect(unit.wet).toBeLessThanOrEqual(1);
  for (let tick = 0; tick < Math.ceil(WET_SECONDS / STEP) + 90; tick++) game.step(STEP, idle);
  expect(unit.wet).toBe(0);
  expect(unit.soak ?? 0).toBe(0);
});

test('sprayed hulls accumulate independently and single bursts only add partial soak', () => {
  const game = yard('wide');
  const center = bot(game, 4.5, 0.5);
  const flank = bot(game, 4.5, 1.48);
  const untouched = bot(game, 15, 0.5);
  for (let tick = 0; tick < 18; tick++) game.step(STEP, spray);
  expect(center.soak ?? 0).toBeGreaterThan(0.2);
  expect(flank.soak ?? 0).toBeGreaterThan(0.2);
  expect(center.wet).toBe(0);
  expect(flank.wet).toBe(0);
  expect(untouched.soak ?? 0).toBe(0);
  expect(untouched.wet).toBe(0);
  const burst = wetTint(0, SOAK_BURST_SECONDS / SOAK_SECONDS);
  expect(burst).toBeGreaterThan(0);
  expect(burst).toBeLessThan(1);
});
