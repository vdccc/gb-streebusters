import { expect, test } from 'bun:test';
import { PracticeDepot, PRACTICE_TAP } from './depot';
import { Game, STEP } from './game';
import type { Input } from './model';
import { DASH_COST, DASH_COOLDOWN, DASH_DURATION, DASH_SPEED } from './movement';
import { cellAt } from './world';

const idle: Input = { x: 0, z: 0, aim: { x: 0.5, z: 13 }, spray: false, burst: false, pulse: false };

test('dash uses movement over aim, spends water once, and cannot repeat on hold or cooldown', () => {
  const { game } = new PracticeDepot();
  const p = game.player;
  const start = { x: p.x, z: p.z };
  const kick = { ...idle, x: -1, dash: true };
  for (let i = 0; i < 10; i++) game.stepPractice(STEP, i === 0 ? kick : { ...idle, dash: true });
  expect(p.x).toBeCloseTo(start.x - DASH_DURATION * DASH_SPEED);
  expect(p.z).toBe(start.z);
  expect(p.water).toBe(100 - DASH_COST);
  expect(game.liters).toBe(DASH_COST);
  expect(game.events.filter((e) => e.kind === 'dash')).toHaveLength(1);
  game.stepPractice(STEP, idle);
  game.stepPractice(STEP, kick);
  expect(p.water).toBe(100 - DASH_COST);
  for (let i = 0; i < Math.ceil(DASH_COOLDOWN / STEP) + 2; i++)
    game.stepPractice(STEP, { ...idle, dash: true });
  expect(game.events.filter((e) => e.kind === 'dash')).toHaveLength(1);
  game.stepPractice(STEP, idle);
  game.stepPractice(STEP, { ...idle, dash: true });
  expect(game.events.filter((e) => e.kind === 'dash')).toHaveLength(2);
  expect(game.liters).toBe(2 * DASH_COST);
});

test('stationary dash follows aim and a single long frame cannot cross a one-tile wall', () => {
  const game = new Game();
  const p = game.player;
  const start = { x: p.x, z: p.z };
  const ahead = cellAt(start.x, start.z + 1);
  game.map.tiles[ahead].solid = true;
  game.step(DASH_DURATION, { ...idle, aim: { x: p.x, z: p.z + 4 }, dash: true });
  expect(game.events.find((e) => e.kind === 'dash')?.from?.z).toBeCloseTo(start.z - 1);
  expect(p.x).toBe(start.x);
  expect(p.z).toBeGreaterThan(start.z);
  expect(p.z).toBeLessThanOrEqual(start.z + 0.25);
  expect(p.dashTime).toBe(0);
});

test('an underfunded dash never moves the player, spends water or starts a cooldown', () => {
  const game = new Game();
  game.skip();
  const p = game.player;
  const { x, z } = p;
  p.water = DASH_COST - 0.01;
  game.step(STEP, { ...idle, dash: true });
  expect({ x: p.x, z: p.z }).toEqual({ x, z });
  expect(p.water).toBeCloseTo(DASH_COST - 0.01);
  expect(p.dashCooldown).toBe(0);
  expect(game.liters).toBe(0);
  expect(game.events.some((e) => e.kind === 'dash')).toBe(false);
});

test('empty tank auto-refills on release, stops outside range, and ignores a disabled tap', () => {
  const { game } = new PracticeDepot();
  const p = game.player;
  Object.assign(p, { x: PRACTICE_TAP.x, z: PRACTICE_TAP.z, water: 0 });
  game.stepPractice(STEP, { ...idle, spray: true });
  expect(p.water).toBe(0);
  expect(game.interaction?.label).toBe('Release spray to refill');
  game.stepPractice(STEP, idle);
  expect(p.water).toBeCloseTo(48 * STEP);
  expect(p.refilling).toBe(true);
  expect(game.interaction?.label).toBe('Auto-refilling');
  const filled = p.water;
  game.map.taps[0].active = false;
  game.stepPractice(STEP, idle);
  expect(p.water).toBe(filled);
  expect(p.refilling).toBe(false);
  game.map.taps[0].active = true;
  p.x -= 2.2;
  game.stepPractice(STEP, idle);
  expect(p.water).toBe(filled);
});

test('auto-refill cannot subsidize a dash at a tap', () => {
  const { game } = new PracticeDepot();
  const p = game.player;
  Object.assign(p, { x: PRACTICE_TAP.x, z: PRACTICE_TAP.z, water: DASH_COST });
  game.stepPractice(STEP, { ...idle, x: -1, dash: true });
  expect(p.water).toBe(0);
  expect(p.refilling).toBe(false);
  game.stepPractice(STEP, idle);
  expect(p.water).toBe(0);
});
