import { expect, test } from 'bun:test';
import { Game } from '../game';
import { cellAt } from '../grid';
import { threatPattern } from '../threats';
import { type Frame } from './behavior';
import { entries } from './gear-motion';
import { Lockworks } from './lockworks';

function street(id: keyof typeof entries) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.phase = 'combat';
  game.wave = 12;
  game.scenery.restore([]);
  for (const tile of game.map.tiles)
    if (Math.abs(tile.x) < 10 && Math.abs(tile.z) < 10) tile.solid = false;
  const p = game.player;
  p.x = 0.5;
  p.z = -3.5;
  game.map.taps = id === 'G09' ? [{ x: p.x, z: p.z, active: true }] : [];
  const aim = { x: 0, z: -1 };
  const frame: Frame = {
    input: { x: 0, z: 0, spray: false, burst: false, pulse: false, aim },
    aim,
    held: false,
    selected: false,
    paid: false,
    rank: 1,
  };
  const ctx = game.combat,
    gear = entries[id].behavior.create();
  function step() {
    ctx.modifiers.steer = 1;
    ctx.modifiers.drift = 1;
    ctx.modifiers.cutThrust = ctx.modifiers.retracing = false;
    gear.preMove?.(ctx, frame);
    gear.postMove?.(ctx, frame);
    gear.settle?.(ctx, frame);
    game.combatTick++;
  }
  function shooter() {
    return game.spawnFixture({
      id: 'dozer',
      kind: 'dozer',
      variant: 'normal',
      position: { x: 0.5, z: -7.5 },
      facing: 0,
      tick: 0,
      count: 1,
      spacing: 0,
      controller: 'ai',
    });
  }
  return { game, ctx, gear, p, frame, step, shooter };
}

test('F4 Curb Runner: approach head-on earns nothing, then one 36-tick steering boost per Glide', () => {
  const { game, p, ctx, step } = street('G05');
  for (let x = -9; x < 10; x++) game.map.tiles[cellAt(x, -4.5)].solid = true;
  p.gliding = true;
  p.glideVelocity.z = -6;
  for (let i = 0; i < 61; i++) step();
  expect(ctx.modifiers.steer).toBe(1);
  p.glideVelocity.z = 0;
  p.glideVelocity.x = 6;
  for (let i = 0; i < 60; i++) {
    p.x += 0.1;
    step();
    expect(ctx.modifiers.steer).toBe(1);
  }
  for (let i = 0; i < 36; i++) {
    step();
    expect(ctx.modifiers.steer).toBe(2);
    expect(p.glideVelocity.x).toBe(6);
  }
  for (let i = 0; i < 72; i++) {
    step();
    expect(ctx.modifiers.steer).toBe(1);
  }
});

test('F8 Ballast qualifies while drifting, resists only current, releases on input and cannot immediately recharge', () => {
  const { game, ctx, p, step, frame } = street('G06');
  const current = (game.machinery = new Lockworks());
  for (let i = 0; i < 91; i++) current.step(game);
  for (let i = 0; i < 29; i++) {
    step();
    expect(ctx.modifiers.drift).toBe(1);
    current.step(game);
  }
  expect(p.x).toBeGreaterThan(0.9);
  step();
  expect(ctx.modifiers.drift).toBe(0);
  frame.input.spray = true;
  step();
  expect(ctx.modifiers.drift).toBe(0);
  expect(ctx.modifiers.guard).toBe(0);
  frame.input.x = 1;
  step();
  expect(ctx.modifiers.drift).toBe(1);
  frame.input.x = 0;
  frame.input.spray = false;
  for (let i = 0; i < 31; i++) step();
  expect(ctx.modifiers.drift).toBe(1);
});

function dashOut() {
  const setup = street('G07');
  const { p, frame, step } = setup;
  frame.input.dash = true;
  setup.gear.preMove!(setup.ctx, frame);
  p.dashAge = 0;
  p.dashTime = 11 / 60;
  setup.gear.postMove!(setup.ctx, frame);
  setup.game.combatTick++;
  frame.input.dash = false;
  p.x = 5.3;
  p.dashAge = 11 / 60;
  p.dashTime = 0;
  step();
  p.dashAge = Infinity;
  frame.input.x = -1;
  return setup;
}

test('F4 Survey Peg returns once over fifteen ticks without dash credit or ram', () => {
  const { p, ctx, step } = dashOut();
  const water = p.water;
  for (let i = 1; i <= 15; i++) {
    step();
    expect(p.x).toBeCloseTo(5.3 - (2 * i) / 15);
    expect(ctx.modifiers.retracing).toBe(true);
    expect(p.dashAge).toBe(Infinity);
    expect(p.gliding).toBe(false);
  }
  step();
  expect(ctx.modifiers.retracing).toBe(false);
  expect(p.water).toBeCloseTo(water - 6);
});

test('F4 Survey Peg stops before a new solid and never resumes through it', () => {
  const { game, p, step } = dashOut();
  game.map.tiles[cellAt(3.5, p.z)].solid = true;
  for (let i = 0; i < 18; i++) step();
  expect(p.x).toBeGreaterThanOrEqual(4.25);
  expect(p.x).toBeLessThan(4.4);
  const stopped = p.x;
  game.map.tiles[cellAt(3.5, p.z)].solid = false;
  step();
  expect(p.x).toBe(stopped);
});

test('Survey Peg rejects an unfunded or late return', () => {
  const { p, step, game } = dashOut();
  p.water = 5;
  step();
  expect(p.water).toBe(5);
  p.water = 20;
  game.combatTick = 32;
  step();
  expect(p.x).toBe(5.3);
  expect(p.water).toBe(20);
});

test('F3 False Cab keeps the graze position, skips committed or blind Dozers, and redirects one new burst', () => {
  const { gear, ctx, p, game, shooter } = street('G08');
  const actor = shooter(),
    pattern = threatPattern('dozer', 12)!;
  gear.dodge!(ctx);
  p.x += 2;
  actor.windup = 0.1;
  expect(gear.redirect!(ctx, actor, pattern)).toBeUndefined();
  actor.windup = 0;
  const wall = game.map.tiles[cellAt(0.5, -5.5)];
  wall.solid = true;
  expect(gear.redirect!(ctx, actor, pattern)).toBeUndefined();
  wall.solid = false;
  expect(gear.redirect!(ctx, actor, pattern)).toEqual({ x: 0.5, z: -3.5 });
  ctx.release(actor.id);
  gear.dodge!(ctx);
  expect(gear.redirect!(ctx, actor, pattern)).toBeUndefined();
});

test('F3 False Cab declines a trapped redirect and expires after 90 ticks', () => {
  const { gear, ctx, game, shooter, p } = street('G08');
  const actor = shooter(),
    pattern = threatPattern('dozer', 12)!;
  gear.dodge!(ctx);
  const walls = [cellAt(p.x - 1, p.z), cellAt(p.x + 1, p.z), cellAt(p.x, p.z + 1)];
  for (const index of walls) game.map.tiles[index].solid = true;
  expect(gear.redirect!(ctx, actor, pattern)).toBeUndefined();
  for (const index of walls) game.map.tiles[index].solid = false;
  game.combatTick = 90;
  expect(gear.redirect!(ctx, actor, pattern)).toBeUndefined();
});

test.each([false, true])(
  'F6 Storm Shutter requires an uninterrupted 60 L and catches one crossing per visit (returned: %s)',
  (returned) => {
    const { gear, ctx, game, p, step, shooter } = street('G09');
    shooter();
    const bolt = {
      x: p.x + 0.9,
      z: p.z + (returned ? -0.7 : -1),
      dx: 0,
      dz: returned ? -1 : 1,
      mass: 0.1,
      speed: 18,
      travel: 0.3,
      returned,
    };
    gear.draw!(ctx, 59);
    game.combatTick += 2;
    gear.draw!(ctx, 1);
    expect(gear.intercept!(ctx, bolt)).toBe(false);
    step();
    gear.draw!(ctx, 59);
    expect(gear.intercept!(ctx, { ...bolt, x: p.x + 1.01 })).toBe(false);
    expect(gear.intercept!(ctx, bolt)).toBe(true);
    expect(gear.intercept!(ctx, bolt)).toBe(false);
    game.combatTick += 3;
    gear.draw!(ctx, 60);
    expect(gear.intercept!(ctx, bolt)).toBe(false);
    p.x += 2;
    step();
    p.x -= 2;
    gear.draw!(ctx, 60);
    expect(gear.intercept!(ctx, bolt)).toBe(true);
  },
);

test('Storm Shutter does not face through a wall or persist beyond 120 ticks', () => {
  const { gear, ctx, game, p, step, shooter } = street('G09');
  shooter();
  const bolt = { x: p.x, z: p.z - 1, dx: 0, dz: 1, mass: 0.1, speed: 18, travel: 0.3 };
  const wall = game.map.tiles[cellAt(0.5, -5.5)];
  wall.solid = true;
  gear.draw!(ctx, 60);
  expect(gear.intercept!(ctx, bolt)).toBe(false);
  p.x += 2;
  step();
  p.x -= 2;
  wall.solid = false;
  gear.draw!(ctx, 60);
  game.combatTick += 120;
  expect(gear.intercept!(ctx, bolt)).toBe(false);
});

test('Crumple Zone ignores invulnerability, caps absorption, halves speed once and requires release', () => {
  const { ctx, gear, p, frame, game, step } = street('G10');
  frame.input.glide = true;
  p.gliding = p.thrusting = true;
  p.glideVelocity.x = 10;
  p.hurt = 0.2;
  expect(gear.absorb!(ctx, 12)).toBe(0);
  expect(p.hurt).toBe(0.2);
  p.hurt = 0;
  expect(gear.absorb!(ctx, 0)).toBe(0);
  expect(gear.absorb!(ctx, 12)).toBe(10);
  expect(p.glideVelocity.x).toBe(5);
  expect(p.hurt).toBe(0);
  expect(p.thrusting).toBe(false);
  step();
  expect(ctx.modifiers.cutThrust).toBe(true);
  frame.input.glide = false;
  step();
  expect(ctx.modifiers.cutThrust).toBe(false);
  p.gliding = true;
  game.combatTick = 719;
  expect(gear.absorb!(ctx, 4)).toBe(0);
  game.combatTick++;
  expect(gear.absorb!(ctx, 4)).toBe(4);
});
