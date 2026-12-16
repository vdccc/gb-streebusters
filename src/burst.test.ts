import { expect, test } from 'bun:test';
import { BURST_LITERS, BURST_COOLDOWN } from './fight';
import { Game, STEP } from './game';
import type { Input } from './model';

const idle: Input = { x: 0, z: 0, aim: { x: -7, z: 5.5 }, spray: false, burst: false, pulse: false };
const press = { ...idle, burst: true };

function combat() {
  const g = new Game(false, 7);
  g.skip();
  return g;
}

test('Counterjet fires on the first step, ignores presses during recovery, and never queues a shot', () => {
  const g = combat();
  const start = g.player.water;
  g.step(STEP, press);
  expect(g.player.water).toBe(start - BURST_LITERS);
  expect(g.player.burstCooldown).toBe(BURST_COOLDOWN);
  expect(g.events.filter((e) => e.kind === 'counterjet')).toHaveLength(1);
  g.step(STEP, press);
  expect(g.player.water).toBe(start - BURST_LITERS);
  for (let i = 0; i < Math.ceil(BURST_COOLDOWN / STEP) + 1; i++) g.step(STEP, idle);
  expect(g.liters).toBe(BURST_LITERS);
  g.step(STEP, press);
  expect(g.liters).toBe(2 * BURST_LITERS);
});

test('dry Counterjet spends nothing and does not start cooldown', () => {
  const g = combat();
  g.player.water = BURST_LITERS - 1;
  g.step(STEP, press);
  expect(g.liters).toBe(0);
  expect(g.player.burstCooldown).toBe(0);
  g.player.water = BURST_LITERS;
  g.step(STEP, press);
  expect(g.liters).toBe(BURST_LITERS);
});

test('active cooldown leaves hose and Pulse usable; the draft freezes it without queuing a shot', () => {
  const g = combat();
  g.step(STEP, press);
  g.survivors.xp = g.survivors.goal;
  g.step(STEP, { ...press, spray: true, pulse: true });
  expect(g.player.streamLanes).toHaveLength(1);
  expect(g.player.pulseCooldown).toBeGreaterThan(0);
  expect(g.survivors.pending).toBe(1);
  expect(g.openFieldDraft()).toBe(true);
  const { water, burstCooldown } = g.player;
  for (let i = 0; i < 80; i++) g.step(STEP, press);
  expect(g.player.burstCooldown).toBe(burstCooldown);
  expect(g.player.water).toBe(water);
  g.chooseFieldCard(g.survivors.choices[0]);
  g.step(STEP, idle);
  expect(g.player.burstCooldown).toBeLessThan(burstCooldown);
  expect(g.player.water).toBe(water);
});

test('prep allows the hose but does not fire Counterjet', () => {
  const g = new Game();
  g.step(STEP, press);
  expect(g.player.burstCooldown).toBe(0);
  expect(g.liters).toBe(0);
});
