import { expect, test } from 'bun:test';
import { BURST_LITERS, BURST_SECONDS } from './fight';
import { Game, STEP } from './game';
import type { Input } from './model';

const idle: Input = { x: 0, z: 0, aim: { x: -7, z: 5.5 }, spray: false, burst: false, pulse: false };
const held = { ...idle, burst: true };
const release = { ...idle, releaseBurst: true };
const ticks = Math.ceil(BURST_SECONDS / STEP);

function combat() {
  const g = new Game(false, 7);
  g.skip();
  return g;
}

function advance(g: Game, n: number, input: Input = held) {
  for (let i = 0; i < n; i++) g.step(STEP, input);
}

test('Burst needs an uninterrupted hold, spends only on release, and never auto-fires', () => {
  const g = combat();
  const start = g.player.water;
  for (let i = 0; i < 2; i++) {
    advance(g, ticks - 1);
    expect(g.player.burstCharge).toBeLessThan(1);
    g.step(STEP, release);
    expect(g.player.burstCharge).toBe(0);
    expect(g.player.water).toBe(start);
  }
  advance(g, ticks);
  expect(g.player.burstCharge).toBe(1);
  advance(g, ticks * 2);
  expect(g.player.water).toBe(start);
  expect(g.events.some((event) => event.kind === 'burst')).toBe(false);
  advance(g, 3, release);
  expect(g.player.burstCharge).toBe(0);
  expect(g.events.filter((event) => event.kind === 'burst')).toHaveLength(1);
  expect(g.player.water).toBe(start - BURST_LITERS);
  expect(g.liters).toBe(BURST_LITERS);
});

test('holding Burst diverts the jet, leaves Pulse available, and cancels without a release', () => {
  const g = combat();
  g.step(STEP, { ...idle, spray: true });
  expect(g.player.streamLanes).toHaveLength(1);
  const initial = g.player.water;
  advance(g, ticks, { ...held, spray: true });
  expect(g.player.spraying).toBe(false);
  expect(g.player.streamLanes).toHaveLength(0);
  expect(g.player.water).toBe(initial);
  g.step(STEP, { ...held, pulse: true });
  expect(g.player.pulseCooldown).toBeGreaterThan(0);
  expect(g.player.burstCharge).toBe(1);
  g.step(STEP, idle);
  g.step(STEP, release);
  expect(g.player.burstCharge).toBe(0);
  expect(g.events.some((event) => event.kind === 'burst')).toBe(false);
});

test('a dry trigger cannot bank a burst; release checks the remaining water again', () => {
  const g = combat();
  g.player.water = BURST_LITERS - 1;
  advance(g, ticks);
  expect(g.player.burstCharge).toBe(0);
  g.player.water = BURST_LITERS;
  g.step(STEP, release);
  expect(g.liters).toBe(0);
  advance(g, ticks);
  expect(g.player.burstCharge).toBe(1);
  g.step(STEP, { ...release, glide: true, x: 1 });
  expect(g.player.water).toBeGreaterThan(BURST_LITERS - 1);
  expect(g.events.some((event) => event.kind === 'burst')).toBe(false);
});

test('earning a pick keeps charging; opening it freezes and resumes the exact charge', () => {
  const g = combat();
  const water = g.player.water;
  advance(g, 9);
  g.survivors.xp = g.survivors.goal;
  g.step(STEP, held);
  expect(g.survivors.pending).toBe(1);
  expect(g.survivors.choices).toHaveLength(0);
  advance(g, 3);
  expect(g.openFieldDraft()).toBe(true);
  expect(g.survivors.choices).not.toHaveLength(0);
  const fraction = g.player.burstCharge;
  const timer = g.timer;
  expect(fraction).toBeCloseTo((13 * STEP) / BURST_SECONDS);
  advance(g, ticks);
  g.step(STEP, release);
  expect(g.player.burstCharge).toBe(fraction);
  expect(g.timer).toBe(timer);
  expect(g.player.water).toBe(water);
  expect(g.events.some((event) => event.kind === 'burst')).toBe(false);
  expect(g.chooseFieldCard(g.survivors.choices[0])).toBe(true);
  advance(g, ticks - 13);
  expect(g.player.burstCharge).toBe(1);
  g.step(STEP, release);
  expect(g.events.filter((event) => event.kind === 'burst')).toHaveLength(1);
  expect(g.player.water).toBe(water - BURST_LITERS);
});
