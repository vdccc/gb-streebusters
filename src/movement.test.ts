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
} from './movement';
import { cellAt } from './world';

const idle: Input = { x: 0, z: 0, aim: { x: 0.5, z: 13 }, spray: false, burst: false, pulse: false };
const east = { ...idle, x: 1, glide: true };

function field() {
  const game = new Game(false, 0x53425553, true);
  // A clear runway isolates propulsion from the street's destructible props and taps.
  game.scenery = new StreetScenery(() => {});
  game.map.taps = [];
  for (const tile of game.map.tiles) tile.solid = false;
  return game;
}

function advance(game: Game, n: number, input: Input) {
  for (let i = 0; i < n; i++) game.step(STEP, input);
}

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

test('Kickturn accepts late countersteer but cannot chain on a quick thrust re-tap', () => {
  const g = field();
  const p = g.player;
  advance(g, 36, east);
  advance(g, 8, idle);
  advance(g, 1, west);
  expect(p.glideVelocity.x).toBeLessThan(-8);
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
