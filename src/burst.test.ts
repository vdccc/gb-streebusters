import { GLIDE_BRAKE, GLIDE_DRAIN } from './movement';
import { cellAt } from './world';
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

test('Last Drop fires once on depletion and rearms after a partial refill', () => {
  const g = combat();
  g.survivors.lastDrop = true;
  g.player.water = 0.01;
  const spray = { ...idle, spray: true };
  g.step(STEP, spray);
  expect(g.player.water).toBe(0);
  const jets = () => g.events.filter((e) => e.kind === 'counterjet');
  const fan = jets()[0].fan!;
  for (const axis of ['x', 'z'] as const) {
    expect(fan.some((point) => point[axis] < g.player[axis])).toBe(true);
    expect(fan.some((point) => point[axis] > g.player[axis])).toBe(true);
  }
  g.step(STEP, spray);
  expect(jets()).toHaveLength(1);
  g.player.water = 0.01;
  g.step(STEP, { ...idle, glide: true, x: 1 });
  expect(jets()).toHaveLength(2);
  expect(g.player.burstCooldown).toBe(0);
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

test('movement spends first; only a fully funded shot adds recoil, starting next step', () => {
  for (const reserve of [0, 0.1]) {
    const g = combat();
    const p = g.player;
    const { x, z } = p;
    const tile = g.map.tiles[cellAt(x, z)];
    Object.assign(tile, { ground: 'road', dirt: 0, wet: 0.8, claimed: false, solid: false });
    const fuel = GLIDE_DRAIN * STEP * 0.8;
    p.water = BURST_LITERS + fuel - reserve;
    p.gliding = true;
    p.glideVelocity.x = 15;
    g.step(STEP, { ...press, aim: { x: x - 5, z }, glide: true, x: 1 });
    expect(p.x - x).toBeCloseTo(15 * STEP);
    const speed = reserve ? 15 : 17;
    expect(p.glideVelocity.x).toBeCloseTo(speed);
    expect(g.liters).toBeCloseTo(fuel + (reserve ? 0 : BURST_LITERS));
    expect(p.water).toBeCloseTo(reserve ? BURST_LITERS - reserve : 0);
    expect(p.boosted).toBe(!!reserve);

    const before = p.x;
    g.step(STEP, idle);
    expect(p.x - before).toBeCloseTo((speed - (GLIDE_BRAKE * STEP) / 2) * STEP, 7);
    expect(p.boosted).toBe(false);
  }
});

test('Glide pays first, then Pulse, then Counterjet, never on a later step', () => {
  for (const available of [26, 27]) {
    const g = combat();
    const p = g.player;
    p.water = available + STEP * GLIDE_DRAIN;
    g.step(STEP, { ...press, glide: true, x: 1, pulse: true });
    expect(p.pulseCooldown).toBe(5);
    expect(p.burstCooldown).toBe(available === 27 ? BURST_COOLDOWN : 0);
    expect(p.water).toBeCloseTo(available === 27 ? 0 : 18);
    expect(g.liters).toBeCloseTo((available === 27 ? 27 : 8) + STEP * GLIDE_DRAIN);
    g.step(STEP, idle);
    expect(g.events.filter((e) => e.kind === 'counterjet')).toHaveLength(available === 27 ? 1 : 0);
  }
});
