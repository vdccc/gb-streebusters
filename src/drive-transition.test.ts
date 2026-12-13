import { expect, test } from 'bun:test';
import { Game, STEP } from './game';
import { GLIDE_MAX_SPEED } from './movement';
import type { Input } from './model';

const rest: Input = { x: 0, z: 0, aim: { x: 12, z: 5.5 }, spray: false, burst: false, pulse: false };
const east = { ...rest, x: 1 };

function launch() {
  const g = new Game();
  for (let i = 0; i < 36; i++) g.step(STEP, { ...east, glide: true });
  expect(g.player.glideVelocity.x).toBeCloseTo(GLIDE_MAX_SPEED);
  return g;
}

test('releasing Shift while holding forward settles directly to walking without a dead frame', () => {
  const g = launch();
  const p = g.player;
  const water = p.water;
  let previous = GLIDE_MAX_SPEED;
  for (let i = 0; i < 24; i++) {
    const x = p.x;
    g.step(STEP, east);
    const speed = (p.x - x) / STEP;
    expect(speed).toBeGreaterThanOrEqual(5.399);
    expect(speed).toBeLessThanOrEqual(previous + 1e-6);
    expect(previous - speed).toBeLessThan(0.5);
    previous = speed;
  }
  expect(p.gliding).toBe(false);
  expect(p.water).toBe(water);
  expect(previous).toBeCloseTo(5.4);
  const x = p.x;
  for (let i = 0; i < 3; i++) g.step(STEP, rest);
  expect(p.x - x).toBeCloseTo(0.135);
  expect(p.glideVelocity.x).toBeCloseTo(0);
});

test('steering redirects the coast on the very first frame without discarding momentum', () => {
  const g = launch();
  const p = g.player;
  const { x, z } = p;
  g.step(STEP, { ...rest, z: 1 });
  expect(p.x - x).toBeGreaterThan(12 * STEP);
  expect(p.z).toBeGreaterThan(z);
  expect(p.gliding).toBe(true);
  expect(p.thrusting).toBe(false);
});

test('countersteering brakes at full speed in under 0.3 seconds even with thrusters on', () => {
  const g = launch();
  const p = g.player;
  const { x } = p;
  for (let i = 0; i < 17; i++) g.step(STEP, { ...rest, x: -1, glide: true });
  expect(p.glideVelocity.x).toBeLessThan(0);
  expect(p.x - x).toBeGreaterThan(1.5);
  expect(p.x - x).toBeLessThan(1.8);
});

test('main tank triples at every rank and adds only the new space to a partial fill', () => {
  const g = new Game(true);
  expect(g.player.water).toBe(300);
  expect(g.player.tank).toBe(300);
  g.player.water -= 50;
  for (let i = 1; i <= 3; i++) {
    g.skip();
    g.timer = STEP;
    g.step(STEP, rest);
    g.choices = ['tank'];
    expect(g.buyUpgrade('tank')).toBe(true);
    expect(g.player.tank).toBe(300 + i * 75);
    expect(g.player.water).toBe(g.player.tank - 50);
  }
  expect(g.map.district).toBe('europe');
});
