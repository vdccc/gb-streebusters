import { expect, test } from 'bun:test';
import { StreetScenery } from './destruction';
import { Game, STEP } from './game';
import { GLIDE_ACCEL, GLIDE_DRAIN, GLIDE_MAX_SPEED, GLIDE_REVERSE_BRAKE } from './movement';
import type { Input } from './model';

const rest: Input = { x: 0, z: 0, aim: { x: 12, z: 5.5 }, spray: false, burst: false, pulse: false };
const east = { ...rest, x: 1 };

function launch() {
  const g = new Game();
  for (let i = 0; i < 36; i++) g.step(STEP, { ...east, glide: true });
  expect(g.player.glideVelocity.x).toBeCloseTo(GLIDE_MAX_SPEED);
  return g;
}

function runway(wet: number) {
  const g = new Game();
  g.scenery = new StreetScenery(() => {});
  g.map.taps = [];
  for (const tile of g.map.tiles) {
    tile.ground = 'road';
    tile.claimed = tile.solid = false;
    tile.dirt = 0;
    tile.wet = wet;
  }
  return g;
}

function coast(wet = 0) {
  const g = runway(wet);
  g.skip();
  for (let i = 0; i < 24; i++) g.step(STEP, { ...east, glide: true });
  g.step(STEP, rest);
  return g;
}

test.each([0, 0.8])('a coasting Dash hands a partial tick back to thrust on wetness %f', (wet) => {
  const g = coast(wet);
  const p = g.player;
  const { x, water } = p;
  g.step(0.19, { ...rest, dash: true });
  expect(p.x - x).toBeCloseTo(0.19 * 24);
  expect(p.dashTime).toBeCloseTo(0.01);
  g.step(0.03, { ...east, glide: true });
  expect(p.x - x).toBeCloseTo(4.8 + (wet ? 15 : 13) * 0.02);
  expect(water - p.water).toBeCloseTo(12 + (wet ? 15.2 : 19) * 0.02);
  expect(p.dashTime).toBe(0);
  expect(p.dashCooldown).toBeCloseTo(1.38);
  expect(p.thrusting).toBe(true);
});

test('a real release can transfer to Dash and coast out without a delayed Kickturn', () => {
  const g = coast(0.8);
  const p = g.player;
  const { water, x } = p;
  g.step(0.21, { ...rest, dash: true });
  expect(p.x - x).toBeCloseTo(4.8 + 0.01 * (15 - 0.06));
  expect(p.glideVelocity.x).toBeCloseTo(15 - 0.12);
  g.step(STEP, { ...rest, x: -1 });
  expect(p.glideVelocity.x).toBeGreaterThan(13);
  expect(p.water).toBeCloseTo(water - 12);
  expect(g.kickturnsRemaining).toBe(1);
});

test('Field Kit freezes paid motion and recovery; combat exit cancels both', () => {
  const g = coast();
  const p = g.player;
  g.survivors.xp = g.survivors.goal;
  g.step(STEP, { ...rest, dash: true });
  expect(g.openFieldDraft()).toBe(true);
  const { x, water, dashTime, dashCooldown } = p;
  g.step(2, { ...rest, dash: true });
  expect(p.x).toBe(x);
  expect(p.dashTime).toBe(dashTime);
  expect(p.dashCooldown).toBe(dashCooldown);
  g.closeFieldDraft();
  g.step(STEP, rest);
  expect(p.x).toBeCloseTo(x + 24 * STEP);
  expect(p.water).toBe(water);
  expect(p.dashCooldown).toBeCloseTo(dashCooldown - STEP);
  g.timer = STEP;
  g.step(STEP, rest);
  expect(g.phase).toBe('upgrade');
  expect(p.dashTime).toBe(0);
  expect(p.dashCooldown).toBe(0);
  expect(p.dashAge).toBe(Infinity);
  expect(p.gliding).toBe(false);
});

test('ending a Glide does not waive recovery, which expires after 96 combat ticks', () => {
  const g = coast();
  const p = g.player;
  const press = { ...rest, dash: true };
  g.step(STEP, press);
  for (let i = 1; i < 80; i++) g.step(STEP, rest);
  expect(p.gliding).toBe(false);
  expect(p.dashCooldown).toBeCloseTo(16 * STEP);
  for (let i = 0; i < 15; i++) g.step(STEP, { ...east, glide: true });
  const water = p.water;
  g.step(STEP, press);
  expect(p.water).toBe(water);
  expect(p.dashCooldown).toBe(0);
  g.step(STEP, press);
  expect(p.water).toBeCloseTo(water - 12);
});

test('a washed straight reaches an intercept earlier at lower cost, without a launch bonus', () => {
  const dry = runway(0);
  const wet = runway(0.8);
  const start = dry.player.x;
  const drive = { ...east, glide: true };
  for (let i = 0; i < 48; i++) {
    dry.step(STEP, drive);
    wet.step(STEP, drive);
    if (i === 0) expect(wet.player.glideVelocity.x).toBeCloseTo(dry.player.glideVelocity.x);
  }
  expect(dry.player.glideVelocity.x).toBeCloseTo(13);
  expect(wet.player.glideVelocity.x).toBeCloseTo(15);
  expect(wet.player.x - start).toBeGreaterThan(dry.player.x - start + 0.25);
  expect(wet.liters).toBeCloseTo(dry.liters * 0.8);
  expect(wet.player.tank - wet.player.water).toBeCloseTo(48 * STEP * GLIDE_DRAIN * 0.8);
});

test('a perpendicular turn retains 85% of the lateral acceleration toward its own target', () => {
  for (const [wet, target, steering] of [
    [0, 13, 1],
    [0.8, 15, 0.85],
  ]) {
    const g = runway(wet);
    const p = g.player;
    p.gliding = true;
    p.glideVelocity.x = 12;
    g.step(STEP, { ...rest, z: 1, glide: true });
    const lateral = (GLIDE_ACCEL * STEP * target) / Math.hypot(12, target);
    expect(p.glideVelocity.z / lateral).toBeCloseTo(steering, 6);
  }
});

test.each([0, 0.8])('full reverse and the coast into a tap at wetness %f', (wet) => {
  const g = runway(wet);
  const p = g.player;
  g.map.taps.push({ x: p.x + 3, z: p.z, active: true });
  p.gliding = true;
  p.glideVelocity.x = 12;
  for (let i = 0; i < 8; i++) g.step(STEP, { ...rest, x: -1, glide: true });
  expect(p.glideVelocity.x).toBeCloseTo(12 - 8 * STEP * GLIDE_REVERSE_BRAKE);
  const water = p.water;
  for (let i = 0; i < 30 && p.gliding; i++) {
    g.step(STEP, rest);
    expect(p.boosted).toBe(false);
    expect(p.water).toBe(water);
  }
  expect(p.gliding).toBe(false);
  g.step(STEP, rest);
  expect(p.refilling).toBe(true);
  expect(p.water).toBeCloseTo(water + 48 * STEP + 12 * STEP ** 2, 6);
});

test('wetness does not change ordinary walking, including dirt and claim penalties', () => {
  for (const [dirt, claimed] of [
    [0, false],
    [0.6, false],
    [0, true],
  ] as const) {
    const g = runway(0.8);
    for (const tile of g.map.tiles) {
      tile.dirt = dirt;
      tile.claimed = claimed;
    }
    for (let i = 0; i < 5; i++) g.step(STEP, east);
    expect(g.player.glideVelocity.x).toBeCloseTo(5.4 * (claimed ? 0.69 : 1 - dirt * 0.22));
    expect(g.player.boosted).toBe(false);
    expect(g.liters).toBe(0);
  }
});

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
