import { expect, test } from 'bun:test';
import { StreetScenery } from './destruction';
import { Game, STEP } from './game';
import type { Input } from './model';
import {
  GLIDE_ACCEL,
  GLIDE_BRAKE,
  GLIDE_DRAIN,
  GLIDE_LAUNCH_ACCEL,
  GLIDE_MAX_SPEED,
  GLIDE_REVERSE_BRAKE,
  isSlipstream,
} from './movement';
import { cellAt } from './world';

const idle: Input = { x: 0, z: 0, aim: { x: 0.5, z: 13 }, spray: false, burst: false, pulse: false };
const east = { ...idle, x: 1, glide: true };

function field(wet = 0) {
  const game = new Game(false, 0x53425553, true);
  // A clear runway isolates propulsion from the street's destructible props and taps.
  game.scenery = new StreetScenery(() => {});
  game.map.taps = [];
  for (const tile of game.map.tiles) {
    tile.solid = tile.claimed = false;
    tile.ground = 'road';
    tile.dirt = 0;
    tile.wet = wet;
  }
  return game;
}

function advance(game: Game, n: number, input: Input) {
  for (let i = 0; i < n; i++) game.step(STEP, input);
}

function gliding(wet = 0) {
  const game = field(wet);
  advance(game, 24, east);
  game.skip();
  return game;
}

test.each([0, 0.8])('Dash travels 4.8 tiles on one payment at wetness %f', (wet) => {
  const game = gliding(wet);
  const p = game.player;
  const { x, z, water } = p;
  const spent = game.liters;
  game.step(STEP, { ...east, dash: true });
  expect(p.dashAge).toBe(0);
  expect(p.dashTime).toBeCloseTo(0.2 - STEP);
  expect(p.glideVelocity).toEqual({ x: 24, z: 0 });
  expect(p.thrusting).toBe(false);
  expect(p.boosted).toBe(false);

  // Neither held thrust nor a second press can redirect the funded impulse.
  game.step(STEP, { ...east, x: -1, dash: true });
  advance(game, 10, { ...east, x: 0, z: -1 });
  expect(p.x - x).toBeCloseTo(4.8, 8);
  expect(p.z).toBe(z);
  expect(p.water).toBeCloseTo(water - 12, 8);
  expect(game.liters - spent).toBeCloseTo(12, 8);
  expect(p.glideVelocity.x).toBeCloseTo(wet ? 15 : 13);
  expect(p.dashTime).toBe(0);
  expect(p.dashCooldown).toBeCloseTo(1.4);
  expect(p.dashAge).toBeCloseTo(11 * STEP);

  game.step(STEP, { ...idle, dash: true });
  expect(p.dashAge).toBe(Infinity);
  expect(p.glideVelocity.x).toBeLessThan(wet ? 15 : 13);
  expect(game.events.filter((e) => e.kind === 'dash')).toHaveLength(1);
});

test('Dash cannot start from prep, rest, walking or a fresh Glide, and never queues', () => {
  const game = field();
  const press = { ...idle, dash: true };
  advance(game, 24, east);
  game.step(STEP, press);
  expect(game.player.dashTime).toBe(0);
  advance(game, 80, idle);
  game.skip();
  game.step(STEP, press);
  expect(game.player.moving).toBe(false);
  advance(game, 6, { ...idle, x: 1 });
  game.step(STEP, press);
  expect(game.player.gliding).toBe(false);
  game.step(STEP, { ...east, dash: true });
  advance(game, 20, east);
  expect(game.player.glideVelocity.x).toBeGreaterThan(8);
  expect(game.player.dashCooldown).toBe(0);
  expect(game.events.some((e) => e.kind === 'dash')).toBe(false);
});

test('Dash requires both the speed and fuel thresholds and follows the coast, not aim', () => {
  const game = gliding();
  const p = game.player;
  const press = { ...idle, x: -0.49, dash: true };
  p.glideVelocity.x = 6.499;
  p.water = 12;
  game.step(STEP, press);
  expect(p.water).toBe(12);
  p.glideVelocity.x = 6.5;
  p.water = 11.999;
  game.step(STEP, press);
  expect(p.water).toBe(11.999);
  expect(p.dashCooldown).toBe(0);
  p.glideVelocity.x = 6.5;
  p.water = 12;
  game.step(STEP, press);
  expect(p.water).toBe(0);
  expect(p.glideVelocity.x).toBeCloseTo(24);
  expect(p.glideVelocity.z).toBe(0);
});

test('a half-strength diagonal Dash wins a fresh Kickturn without spending or restoring it', () => {
  for (const spent of [false, true]) {
    const game = gliding();
    const p = game.player;
    if (spent) {
      game.step(STEP, { ...idle, x: -1 });
      advance(game, 8, { ...east, x: -1 });
    }
    const before = p.water;
    game.step(STEP, { ...idle, x: spent ? 0.4 : -0.4, z: 0.3, dash: true });
    expect(p.water).toBeCloseTo(before - 12);
    expect(p.glideVelocity.x).toBeCloseTo(spent ? 19.2 : -19.2);
    expect(p.glideVelocity.z).toBeCloseTo(14.4);
    expect(game.kickturnsRemaining).toBe(spent ? 0 : 1);
  }
});

test('a wall ends Dash, cancels the follow-up, and keeps only the sliding axis', () => {
  const game = gliding();
  const p = game.player;
  p.x = 0.5;
  p.z = 0.5;
  for (let z = 0; z < 5; z++) game.map.tiles[cellAt(2.5, z + 0.5)].solid = true;
  game['fight']['spawn']('clerk', { x: 1, z: 1 });
  game.enemies[0].hp = 1;
  game.step(STEP, { ...idle, x: 1, z: 1, dash: true });
  expect(p.dashChain).toBe(1);
  advance(game, 4, idle);
  expect(p.dashChain).toBe(0);
  expect(p.dashTime).toBe(0);
  expect(p.dashCooldown).toBeGreaterThan(1.4);
  expect(p.glideVelocity.x).toBe(0);
  expect(p.glideVelocity.z).toBeGreaterThan(12);
  expect(p.glideVelocity.z).toBeLessThanOrEqual(13);
  expect(p.x).toBeLessThanOrEqual(1.75);
  advance(game, 4, idle);
  expect(p.z).toBeGreaterThan(2.5);
  expect(p.glideVelocity.x).toBe(0);
});

test('a forward glide launches quickly, spends fuel continuously, and caps speed', () => {
  const game = field();
  const p = game.player;
  const start = { x: p.x, z: p.z };
  advance(game, 1, east);
  expect(p.thrusting).toBe(true);
  expect(p.gliding).toBe(true);
  expect(p.glideVelocity.x).toBeCloseTo(GLIDE_LAUNCH_ACCEL * STEP);
  expect(p.x - start.x).toBeLessThan(0.01);
  expect(p.water).toBeCloseTo(p.tank - GLIDE_DRAIN * STEP);
  advance(game, 19, east);
  expect(p.glideVelocity.x).toBeGreaterThan(GLIDE_MAX_SPEED * 0.8);
  expect(p.glideVelocity.x).toBeLessThan(GLIDE_MAX_SPEED * 0.85);
  expect(p.z).toBe(start.z);
  expect(p.water).toBeCloseTo(p.tank - GLIDE_DRAIN / 3);
  advance(game, 70, east);
  expect(p.glideVelocity.x).toBeCloseTo(GLIDE_MAX_SPEED);
  expect(p.water).toBeCloseTo(p.tank - GLIDE_DRAIN * 1.5);
  expect(game.liters).toBeCloseTo(GLIDE_DRAIN * 1.5);
  expect(game.events.filter((e) => e.kind === 'glide')).toHaveLength(1);
});

test('only clean, open, unclaimed road carries thrust at the wetness threshold', () => {
  const game = field(0.25);
  const tile = game.map.tiles[cellAt(game.player.x, game.player.z)];
  expect(isSlipstream({ ...tile, solid: true })).toBe(false);
  advance(game, 1, east);
  expect(game.player.boosted).toBe(true);
  expect(game.liters).toBeCloseTo(15.2 * STEP, 8);

  for (const change of [{ wet: 0.249 }, { dirt: 0.01 }, { claimed: true }, { ground: 'paving' }]) {
    const g = field(0.8);
    Object.assign(g.map.tiles[cellAt(g.player.x, g.player.z)], change);
    g.player.glideVelocity.x = GLIDE_MAX_SPEED;
    advance(g, 1, east);
    expect(g.player.boosted).toBe(false);
    expect(g.player.glideVelocity.x).toBeCloseTo(GLIDE_MAX_SPEED);
    expect(g.liters).toBeCloseTo(GLIDE_DRAIN * STEP, 8);
  }
});

test('spray prepares the next step, not the current one, and residual shine expires', () => {
  const game = field();
  const p = game.player;
  const tile = game.map.tiles[cellAt(p.x, p.z)];
  game.stepPractice(STEP, { ...east, spray: true });
  expect(tile.wet).toBeCloseTo(0.8);
  expect(p.boosted).toBe(false);
  const spent = game.liters;
  game.stepPractice(STEP, east);
  expect(p.boosted).toBe(true);
  expect(game.liters - spent).toBeCloseTo(15.2 * STEP, 8);

  advance(game, 52, idle);
  expect(tile.wet).toBeGreaterThan(0);
  expect(tile.wet).toBeLessThan(0.25);
  advance(game, 1, east);
  expect(p.boosted).toBe(false);
});

test('a nearby sprinkler prepares a route without independent player spray', () => {
  const game = field();
  const p = game.player;
  game.skip();
  game.deployables.push({ kind: 'sprinkler', x: p.x + 1, z: p.z, hp: 20, capacity: 20 });
  advance(game, 13, idle);
  expect(game.map.tiles[cellAt(p.x, p.z)].wet).toBe(0);
  advance(game, 5, idle);
  advance(game, 1, east);
  expect(p.boosted).toBe(true);
  expect(game.liters).toBeCloseTo(15.2 * STEP, 8);
});

test('diagonal thrust samples the departure tile, then decelerates normally on dry road', () => {
  const game = field();
  const p = game.player;
  p.x = p.z = 0.95;
  game.clean(cellAt(p.x, p.z), 1);
  p.gliding = true;
  p.glideVelocity.x = p.glideVelocity.z = 15 * Math.SQRT1_2;
  const diagonal = { ...east, z: 1 };
  advance(game, 1, diagonal);
  expect(p.x).toBeGreaterThan(1);
  expect(p.x).toBeCloseTo(p.z);
  expect(p.boosted).toBe(true);
  expect(game.liters).toBeCloseTo(15.2 * STEP, 8);
  advance(game, 1, diagonal);
  expect(p.boosted).toBe(false);
  expect(Math.hypot(p.glideVelocity.x, p.glideVelocity.z)).toBeCloseTo(15 - GLIDE_ACCEL * STEP);
  expect(game.liters).toBeCloseTo(1.8 * GLIDE_DRAIN * STEP, 8);
  advance(game, 10, diagonal);
  expect(Math.hypot(p.glideVelocity.x, p.glideVelocity.z)).toBeCloseTo(GLIDE_MAX_SPEED);
});

test.each([0, 0.8])('half-funded thrust at wetness %f coasts for the remaining half tick', (wet) => {
  const game = field(wet);
  const p = game.player;
  const fuel = (wet ? 15.2 : 19) * STEP * 0.5;
  p.water = fuel;
  p.gliding = true;
  p.glideVelocity.x = 12;
  const x = p.x;
  const held = { ...idle, glide: true };
  advance(game, 1, held);
  expect(p.water).toBe(0);
  expect(p.thrusting).toBe(false);
  expect(p.boosted).toBe(false);
  expect(p.glideVelocity.x).toBeCloseTo(12 + ((GLIDE_ACCEL - GLIDE_BRAKE) * STEP) / 2, 8);
  expect(p.x - x).toBeCloseTo((12 + (GLIDE_ACCEL * STEP) / 4) * STEP, 8);
  advance(game, 1, held);
  expect(p.glideVelocity.x).toBeCloseTo(12 - GLIDE_BRAKE * STEP);
  expect(game.liters).toBeCloseTo(fuel, 8);
});

test('stationary takeoff uses the aim direction, then retains momentum without steering input', () => {
  const game = field();
  const p = game.player;
  const { x, z } = p;
  advance(game, 6, { ...idle, aim: { x, z: z - 3 }, glide: true });
  const lift = game.events.find((event) => event.kind === 'glide');
  expect(lift?.from).toEqual({ x, z: z + 1 });
  expect(p.z).toBeLessThan(z);
  const started = p.z;
  advance(game, 6, { ...idle, aim: { x: x + 3, z: p.z + 3 }, glide: true });
  expect(p.z).toBeLessThan(started);
  expect(p.x).toBe(x);
});

test('release cuts thrust and fuel use, but carries momentum for about a second', () => {
  const game = field();
  const p = game.player;
  advance(game, 66, east);
  const { water, x, z } = p;
  advance(game, 30, idle);
  expect(p.thrusting).toBe(false);
  expect(p.gliding).toBe(true);
  expect(p.x).toBeGreaterThan(x + 4);
  expect(p.z).toBe(z);
  expect(p.glideVelocity.x).toBeCloseTo(GLIDE_MAX_SPEED - GLIDE_BRAKE * 0.5);
  expect(p.water).toBe(water);
  advance(game, 36, idle);
  expect(p.gliding).toBe(false);
  expect(p.glideVelocity).toEqual({ x: 0, z: 0 });
  advance(game, 1, { ...idle, z: 1 });
  expect(p.z).toBeGreaterThan(z);
});

test('depletion only spends available water and coasts even if glide remains held', () => {
  const game = field();
  const p = game.player;
  const fuel = GLIDE_DRAIN * (0.75 + STEP * 0.5);
  p.water = fuel;
  advance(game, 45, east);
  expect(p.thrusting).toBe(true);
  advance(game, 1, east);
  expect(p.thrusting).toBe(false);
  expect(p.gliding).toBe(true);
  expect(p.water).toBe(0);
  expect(game.liters).toBeCloseTo(fuel);
  const { x } = p;
  advance(game, 12, { ...idle, glide: true });
  expect(p.x).toBeGreaterThan(x + 1);
  expect(p.water).toBe(0);
  expect(game.liters).toBeCloseTo(fuel);
  expect(game.events.filter((e) => e.kind === 'glide')).toHaveLength(1);
});

test('reversing held glide brakes first instead of turning on a dime', () => {
  const game = field();
  const p = game.player;
  advance(game, 16, east);
  const { x } = p;
  const initialSpeed = p.glideVelocity.x;
  const west = { ...east, x: -1 };
  advance(game, 6, west);
  expect(p.thrusting).toBe(true);
  expect(p.x).toBeGreaterThan(x);
  expect(p.glideVelocity.x).toBeCloseTo(initialSpeed - GLIDE_REVERSE_BRAKE * 0.1);
  advance(game, 7, west);
  expect(p.glideVelocity.x).toBeLessThan(0);
});

test('a sharp turn does not get the forward launch boost', () => {
  const game = field();
  const p = game.player;
  advance(game, 8, east);
  const velocity = { ...p.glideVelocity };
  advance(game, 1, { ...east, x: 0, z: 1 });
  const change = Math.hypot(p.glideVelocity.x - velocity.x, p.glideVelocity.z - velocity.z);
  expect(change).toBeCloseTo(GLIDE_ACCEL * STEP);
  expect(p.glideVelocity.x).toBeGreaterThan(p.glideVelocity.z * 10);
});

test('a long step cannot tunnel through a wall and only clears the blocked velocity axis', () => {
  const game = field();
  const p = game.player;
  const { x, z } = p;
  for (let dz = -3; dz <= 10; dz++) game.map.tiles[cellAt(x + 1, z + dz)].solid = true;
  p.gliding = true;
  Object.assign(p.glideVelocity, { x: 9, z: 9 });
  game.step(0.2, idle);
  expect(p.x).toBeGreaterThan(x);
  expect(p.x).toBeLessThanOrEqual(x + 0.25);
  expect(p.z).toBeGreaterThan(z + 1);
  expect(p.glideVelocity.x).toBe(0);
  expect(p.glideVelocity.z).toBeGreaterThan(6);
  game.step(1, idle);
  expect(p.x).toBeLessThanOrEqual(x + 0.25);
  expect(p.glideVelocity).toEqual({ x: 0, z: 0 });
});

test('empty tank auto-refills on release, stops outside range, and ignores a disabled tap', () => {
  const game = new Game();
  const p = game.player;
  Object.assign(p, { x: game.map.taps[0].x, z: game.map.taps[0].z, water: 0 });
  game.stepPractice(STEP, { ...idle, spray: true });
  expect(p.water).toBe(0);
  expect(game.interaction?.label).toBe('Release spray to refill');
  game.stepPractice(STEP, idle);
  expect(p.water).toBeCloseTo(48 * STEP);
  expect(p.refilling).toBe(true);
  expect(game.interaction?.label).toBe('Refilling');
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

test('a tap never refills while thrusting or coasting, and a dry held engine cannot cycle fuel', () => {
  const game = new Game();
  const p = game.player;
  Object.assign(p, { x: game.map.taps[0].x, z: game.map.taps[0].z, water: 5 });
  const west = { ...east, x: -1 };
  for (let i = 0; i < 10; i++) game.stepPractice(STEP, west);
  expect(p.thrusting).toBe(true);
  expect(p.water).toBeCloseTo(5 - 10 * GLIDE_DRAIN * STEP);
  expect(game.interaction?.label).toBe('Release glide to refill');
  const fuel = p.water;
  game.stepPractice(STEP, idle);
  expect(p.thrusting).toBe(false);
  expect(p.gliding).toBe(true);
  expect(p.water).toBe(fuel);
  expect(game.interaction?.label).toBe('Refill after coasting');
  for (let i = 0; i < 30 && p.gliding; i++) game.stepPractice(STEP, idle);
  expect(p.gliding).toBe(false);
  game.stepPractice(STEP, idle);
  expect(p.water).toBeGreaterThan(fuel);

  p.water = 0;
  game.stepPractice(STEP, west);
  expect(p.water).toBe(0);
  expect(p.refilling).toBe(false);
  game.stepPractice(STEP, idle);
  expect(p.water).toBeCloseTo(STEP * 48);
});

test('engaging thrusters while walking adds to current actual momentum', () => {
  const game = field();
  const p = game.player;
  advance(game, 3, { ...idle, x: 1 });
  const start = p.x;
  advance(game, 1, { ...idle, x: 1 });
  const walked = p.x - start;
  const before = p.x;
  advance(game, 1, east);
  expect(p.glideVelocity.x).toBeCloseTo(walked / STEP + GLIDE_LAUNCH_ACCEL * STEP);
  expect(p.x - before).toBeGreaterThan(walked);
  advance(game, 9, east);
  expect(p.glideVelocity.x).toBeGreaterThan(GLIDE_MAX_SPEED * 0.8);
});

const west = { ...idle, x: -1 };

test('Kickturn banks momentum on release without a speed boost, teleport or invulnerability', () => {
  const g = field();
  const p = g.player;
  advance(g, 36, east);
  const { water, x, z, hp } = p;
  const spent = g.liters;
  advance(g, 1, { ...idle, x: -0.6, z: 0.6 });
  const speed = Math.hypot(p.glideVelocity.x, p.glideVelocity.z);
  expect(speed).toBeCloseTo(GLIDE_MAX_SPEED * 0.8 - 24 * STEP);
  expect(p.glideVelocity.x).toBeCloseTo(-p.glideVelocity.z);
  expect(p.x).toBeLessThan(x);
  expect(p.z).toBeGreaterThan(z);
  expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(GLIDE_MAX_SPEED * STEP);
  expect(p.water).toBeCloseTo(water - 4);
  expect(g.liters - spent).toBeCloseTo(4);
  expect(p.hp).toBe(hp);
  expect(p.hurt).toBe(0);
  expect(p.thrusting).toBe(false);
  expect(g.events.filter((e) => e.kind === 'glide')).toHaveLength(2);
});

test.each([0, 0.8])('Kickturn at wetness %f accepts late countersteer but cannot chain', (wet) => {
  const g = field(wet);
  const p = g.player;
  advance(g, 36, east);
  advance(g, 8, idle);
  const before = p.glideVelocity.x;
  const cost = g.liters;
  advance(g, 1, west);
  expect(p.glideVelocity.x).toBeLessThan(-8);
  expect(p.glideVelocity.x).toBeCloseTo(-before * 0.8 + 24 * STEP);
  expect(g.liters - cost).toBeCloseTo(4);
  expect(p.boosted).toBe(false);
  advance(g, 2, { ...west, glide: true });
  const water = p.water;
  advance(g, 1, { ...idle, x: 1 });
  expect(p.water).toBe(water);
  expect(p.glideVelocity.x).toBeLessThan(0);
  advance(g, 60, idle);
  advance(g, 36, east);
  const rearmed = p.water;
  advance(g, 1, west);
  expect(p.water).toBeCloseTo(rearmed - 4);
});

test('late, pre-held, slow, weak or unaffordable reversals brake normally', () => {
  for (const reason of ['late', 'pre-held', 'slow', 'weak', 'dry']) {
    const g = field();
    const p = g.player;
    advance(g, reason === 'slow' ? 12 : 36, east);
    if (reason === 'late') advance(g, 9, idle);
    if (reason === 'pre-held') advance(g, 1, { ...west, glide: true });
    if (reason === 'dry') p.water = 3.9;
    const { water } = p;
    const before = p.glideVelocity.x;
    advance(g, 1, reason === 'weak' ? { ...idle, x: -0.2 } : west);
    expect(p.glideVelocity.x).toBeCloseTo(before - GLIDE_REVERSE_BRAKE * STEP);
    expect(p.water).toBe(water);
  }
});

test.each([0, 1, 2, 3])('Bearings %i reduce drag only for wet coasting without input', (rank) => {
  for (const wet of [0, 0.8]) {
    const g = field(wet);
    g.survivors.rank.bearings = rank;
    const p = g.player;
    p.gliding = true;
    p.glideVelocity.x = 12;
    advance(g, 1, idle);
    const drag = GLIDE_BRAKE * (wet ? 1 - 0.08 * rank : 1);
    expect(p.glideVelocity.x).toBeCloseTo(12 - drag * STEP, 8);
    const speed = p.glideVelocity.x;
    advance(g, 1, west);
    expect(p.glideVelocity.x).toBeCloseTo(speed - GLIDE_REVERSE_BRAKE * STEP, 8);
    expect(g.liters).toBe(0);
  }
});

test.each([true, false])('both wake flanks respect cover and range (wall=%s)', (wall) => {
  const game = field(0.8);
  game.skip();
  game.survivors.rider = true;
  const p = game.player;
  p.gliding = p.thrusting = true;
  p.glideVelocity.x = 10;
  for (const offset of [-2, 2, 3]) {
    game['fight']['spawn']('clerk', { x: p.x, z: p.z + offset });
  }
  game.map.tiles[cellAt(p.x, p.z + 1)].solid = wall;
  advance(game, 1, west);
  const [north, south, far] = game.enemies;
  expect(north.vz).toBeCloseTo(-5 * (1 - 6 * STEP));
  expect(south.vz).toBeCloseTo(wall ? 0 : -north.vz);
  expect(far.vz).toBe(0);
  expect(game.enemies.every((e) => e.hp === e.capacity && !e.directHit && !e.wet)).toBe(true);
  advance(game, 2, west);
  expect(game.liters).toBe(4);
  const wakes = game.events.filter((e) => e.kind === 'wake');
  expect(wakes).toHaveLength(2);
  expect(Math.min(...wakes.map((e) => e.at.z))).toBeCloseTo(p.z - 2.5);
  expect(Math.max(...wakes.map((e) => e.at.z))).toBeCloseTo(p.z + (wall ? 0.5 : 2.5));
});

test('upgraded Kickturn sends a fresh wake on each paid wet combat release only', () => {
  const game = field(1);
  game.survivors.rider = true;
  game.survivors.rank.kickturn = 1;
  advance(game, 32, east);
  advance(game, 1, west);
  expect(game.events.some((e) => e.kind === 'wake')).toBe(false); // Prep
  game.skip();
  for (const [i, x] of [1, -1, 1, -1].entries()) {
    advance(game, 6, { ...east, x: -x });
    const p = game.player;
    game.map.tiles[cellAt(p.x, p.z)].wet = i === 2 ? 0 : 0.8;
    if (i === 3) p.water = 3.99;
    const before = game.liters;
    advance(game, 2, { ...idle, x });
    expect(game.liters - before).toBeCloseTo(i === 3 ? 0 : 4);
    expect(game.events.filter((e) => e.kind === 'wake')).toHaveLength(i === 0 ? 2 : 4);
  }
});

test('Kickturn allows one turn by default and unlimited fuel-paid turns after one upgrade', () => {
  for (const [rank, limit] of [1, Infinity].entries()) {
    const g = field();
    g.survivors.rank.kickturn = rank;
    const p = g.player;
    let direction = 1;
    advance(g, 36, east);
    expect(g.kickturnsRemaining).toBe(limit);
    for (let turn = 0; turn < (Number.isFinite(limit) ? limit : 6); turn++) {
      const water = p.water;
      direction *= -1;
      advance(g, 1, { ...idle, x: direction });
      expect(p.water).toBeCloseTo(water - 4);
      expect(p.glideVelocity.x * direction).toBeGreaterThan(8);
      expect(g.kickturnsRemaining).toBe(limit - turn - 1);
      const afterTurn = p.water;
      advance(g, 2, { ...idle, x: direction });
      expect(p.water).toBe(afterTurn); // same release cannot spend again
      advance(g, 26, { ...east, x: direction });
      expect(p.gliding).toBe(true);
    }
    const before = p.water;
    if (Number.isFinite(limit)) {
      advance(g, 1, { ...idle, x: -direction });
      expect(p.water).toBe(before);
      expect(p.glideVelocity.x * direction).toBeGreaterThan(8);
    } else {
      p.water = 3.99;
      advance(g, 1, { ...idle, x: -direction });
      expect(p.water).toBe(3.99);
      expect(p.glideVelocity.x * direction).toBeGreaterThan(8);
    }
    advance(g, 70, idle);
    expect(p.gliding).toBe(false);
    expect(g.kickturnsRemaining).toBe(limit);
  }
});

test.each(['kickturn', 'bumper'] as const)(
  '%s ranks are optional picks and their wave gates cannot be skipped',
  (card) => {
    const g = new Game(false, 23);
    const kit = g.survivors;
    for (let wave = 1; wave <= 8; wave++) {
      while (g.wave < wave) g['nextWave']();
      // Spread multiple earned offers over each wave without consuming a reserved
      // Echo or Rust card to acquire a glide upgrade.
      for (let offer = 0; offer < 6; offer++) {
        kit.xp = kit.goal;
        kit.pickup(5, g.player);
        // The real draft starts only after salvage is credited. Wave 1 also
        // throttles credit; tick the passive clock without adding new XP.
        kit.tick(5, g.player, [], () => {});
        expect(g.openFieldDraft()).toBe(true);
        const ceiling = wave < 2 ? 0 : card === 'kickturn' || wave < 4 ? 1 : wave < 7 ? 2 : 3;
        if (kit.rank[card] >= ceiling) expect(kit.choices).not.toContain(card);
        const choice = kit.choices.includes(card) ? card : kit.choices[0];
        expect(g.chooseFieldCard(choice)).toBe(true);
        expect(kit.rank[card]).toBeLessThanOrEqual(ceiling);
      }
    }
    expect(kit.rank[card]).toBe(card === 'kickturn' ? 1 : 3);
    if (card === 'kickturn') expect(g.kickturnsRemaining).toBe(Infinity);
    expect(new Game().kickturnsRemaining).toBe(1);
  },
);
