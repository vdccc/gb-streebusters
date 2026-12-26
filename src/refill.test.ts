import { expect, test } from 'bun:test';
import { Game, STEP } from './game';
import type { Input, Point } from './model';
import { cellAt } from './world';

const idle: Input = { x: 0, z: 0, aim: { x: 0, z: 0 }, spray: false, burst: false, pulse: false };

function atTap() {
  const game = new Game();
  standAt(game, game.map.taps[0]);
  game.player.water = 0;
  return game;
}

function standAt(game: Game, { x, z }: Point) {
  Object.assign(game.player, { x, z });
}

function gain(game: Game, dt: number) {
  const before = game.player.water;
  game.step(dt, idle);
  return game.player.water - before;
}

test('a continuous tap doubles flow smoothly in two seconds, then caps at the tank limit', () => {
  const game = atTap();
  let last = 0;
  for (let frame = 0; frame < 120; frame++) {
    const flow = gain(game, STEP) / STEP;
    expect(flow).toBeGreaterThan(last);
    expect(flow).toBeCloseTo(48 + (frame + 0.5) * STEP * 24);
    last = flow;
  }
  expect(game.player.water).toBeCloseTo(144);
  expect(gain(game, 1)).toBeCloseTo(96);
  expect(game.player.refilling).toBe(true);
  expect(gain(game, 1)).toBeCloseTo(60);
  expect(game.player.water).toBe(game.player.tank);
  expect(game.player.refilling).toBe(false);
  game.player.water -= 50;
  expect(gain(game, 0.5)).toBeCloseTo(27);
});

test('Plumbing scales both the rise and ceiling, including a step crossing the cap', () => {
  const game = atTap();
  game.levels.refill = 1;
  expect(gain(game, 1)).toBeCloseTo(60 * 1.4);
  expect(gain(game, 1.5)).toBeCloseTo((84 + 48) * 1.4);
  expect(gain(game, 0.125)).toBeCloseTo(12 * 1.4);
});

test('leaving range, losing a tap, firing or using glide breaks the continuous refill', () => {
  for (const action of ['walk', 'disable', 'spray', 'burst', 'pulse', 'glide'] as const) {
    const game = atTap();
    const tap = game.map.taps[0];
    gain(game, 1);
    if (action === 'walk') game.player.x += 2;
    if (action === 'disable') tap.active = false;
    game.step(STEP, { ...idle, [action]: true });
    expect(game.player.refilling).toBe(false);
    tap.active = true;
    standAt(game, tap);
    for (let i = 0; game.player.gliding && i < 60; i++) game.step(STEP, idle);
    expect(game.player.gliding).toBe(false);
    expect(gain(game, 0.5)).toBeCloseTo(27);
  }
});

test('partial wet thrust interrupts a live tap until the coast ends, then pressure starts over', () => {
  const game = atTap();
  const p = game.player;
  gain(game, 1);
  Object.assign(game.map.tiles[cellAt(p.x, p.z)], { ground: 'road', wet: 0.8, dirt: 0, claimed: false });
  p.water = 15.2 * STEP * 0.5;
  p.glideVelocity.x = 2;
  game.step(STEP, { ...idle, glide: true });
  expect(p.water).toBe(0);
  expect(p.refilling).toBe(false);
  expect(p.gliding).toBe(true);
  for (let i = 0; p.gliding && i < 20; i++) expect(gain(game, STEP)).toBe(0);
  expect(p.gliding).toBe(false);
  expect(gain(game, STEP)).toBeCloseTo(48 * STEP + 12 * STEP ** 2, 6);
});

test('a paid Dash on the last 12 L crosses a tap without taking on water', () => {
  const game = atTap();
  game.skip();
  const p = game.player;
  p.water = 12;
  p.gliding = true;
  p.glideVelocity.x = 8;
  game.step(STEP, { ...idle, dash: true });
  expect(p.water).toBe(0);
  expect(game.liters).toBe(12);
  expect(p.refilling).toBe(false);
  expect(gain(game, STEP)).toBe(0);
  expect(p.dashTime).toBeGreaterThan(0);
});

test('a different faucet starts fresh, accelerates and stops when destroyed', () => {
  const game = atTap();
  game.select('tap');
  expect(game.place({ x: 3.5, z: 6.5 })).toBe(true);
  const tap = game.deployables[0];
  expect(gain(game, 1)).toBeCloseTo(60);
  standAt(game, tap);
  expect(gain(game, 1)).toBeCloseTo(60);
  expect(gain(game, 1)).toBeCloseTo(84);
  game.damageBuild(tap, tap.hp);
  expect(gain(game, 1)).toBe(0);
  expect(game.player.refilling).toBe(false);
});

test('prep flows into combat, but equipment reports stop the tap and reset its pressure', () => {
  const game = atTap();
  gain(game, 1);
  game.skip();
  expect(gain(game, STEP)).toBeCloseTo(72 * STEP + 12 * STEP ** 2, 6);
  game.timer = STEP;
  game.step(STEP, idle);
  expect(game.phase).toBe('upgrade');
  expect(game.player.refilling).toBe(false);
  expect(gain(game, 20)).toBe(0);
  const fitting = game.choices.find((choice) => choice !== 'refill' && choice !== 'tank')!;
  expect(game.buyUpgrade(fitting)).toBe(true);
  expect(gain(game, STEP)).toBeCloseTo(48 * STEP + 12 * STEP ** 2, 6);
});
