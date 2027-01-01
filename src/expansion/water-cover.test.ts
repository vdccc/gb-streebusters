import { expect, test } from 'bun:test';
import { STEP } from '../game';
import { cellAt } from '../grid';
import { calibration } from '../polygon/calibration.test-helper';
import { scriptedInput } from '../polygon/controllers';
import { fixture } from '../polygon/fixtures';
import { TrialSession } from '../polygon/session';
import type { Frame } from './behavior';
import { entries } from './water-cover';

function street(id: keyof typeof entries) {
  const { game, target, input } = calibration();
  const ctx = game.combat;
  const mechanic = entries[id].behavior.create();
  const frame: Frame = { input, aim: { x: 0, z: 1 }, held: true, selected: true, paid: false, rank: 1 };
  game.scenery.restore([]);
  for (let z = 0; z <= 8; z++) for (let x = -2; x <= 7; x++) game.map.tiles[cellAt(x, z)].solid = false;
  Object.assign(game.player, { x: 0.5, z: 0.5, water: 100 });
  Object.assign(target, { x: 0.5, z: 6 });
  function advance(ticks: number) {
    for (let i = 0; i < ticks; i++) {
      game.effects.length = 0;
      frame.paid = false;
      mechanic.preMove?.(ctx, frame);
      mechanic.fire!(ctx, frame);
      mechanic.settle?.(ctx, frame);
      game.combatTick++;
    }
  }
  return { game, target, frame, mechanic, ctx, advance };
}

const oblique = { x: 0.6, z: 0.8 };
const freight = { minX: -1, maxX: 6, minZ: 3, maxZ: 4 };

test('F4 Gutter Runner turns only along an unbroken face, even after swapping away', () => {
  for (const kind of ['freight', 'wall', 'square', 'edge', 'corner', 'second wall', 'beyond']) {
    const { game, target, frame, advance } = street('W07');
    Object.assign(target, { x: kind === 'beyond' ? 6.4 : 4.5, z: 2.6 });
    if (kind !== 'square') frame.aim = oblique;
    if (kind === 'freight')
      game.covers.push({ id: 1, kind: 'car', current: freight, previous: freight });
    else for (let x = 0; x <= (kind === 'edge' ? 2 : 7); x++) game.map.tiles[cellAt(x, 3)].solid = true;
    if (kind === 'corner') frame.aim = { x: Math.SQRT1_2, z: Math.SQRT1_2 };
    if (kind === 'second wall') game.map.tiles[cellAt(3, 2)].solid = true;
    advance(1);
    frame.selected = false;
    advance(10);
    const hit = kind === 'freight' || kind === 'wall';
    expect(target.capacity - target.hp).toBeCloseTo(hit ? 22 : 0);
    expect(game.liters).toBe(4);
  }
});

test('Gutter Runner splashes a direct hit, with no free launch on switch or dry press', () => {
  const { game, target, frame, advance } = street('W07');
  target.z = 2;
  game.player.water = 3;
  advance(5);
  expect(target.hp).toBe(target.capacity);
  game.player.water = 8;
  advance(3);
  frame.selected = false;
  advance(5);
  frame.selected = true;
  advance(22);
  expect(target.capacity - target.hp).toBeCloseTo(15);
  expect(game.liters).toBe(4);
  advance(1);
  expect(game.liters).toBe(8);
});

test('F4 Standpipe aims around cover; a cut feed needs a fresh paid placement', () => {
  const { game, target, frame, advance } = street('W08');
  Object.assign(target, { x: 2.5, z: 4.5 });
  game.map.tiles[cellAt(1, 2)].solid = true;
  advance(10);
  expect(target.hp).toBe(target.capacity);
  frame.aim = { x: 1, z: 0 };
  advance(5);
  const hp = target.hp;
  expect(hp).toBeLessThan(target.capacity);
  expect(game.liters).toBeCloseTo(3 + 8 / 6);
  game.covers.push({ id: 1, kind: 'car', previous: freight, current: freight });
  advance(1);
  expect(target.hp).toBeLessThan(hp);
  game.covers.length = 0;
  advance(12);
  expect(target.capacity - target.hp).toBeCloseTo((5 * game.rules.mechanic.W08.damage) / 60);
  expect(game.liters).toBeCloseTo(3 + 8 / 6);
  advance(3);
  expect(game.liters).toBeCloseTo(6 + 8 / 6);
});

test.each(['wall', 'release', 'swap', 'dry'])('Standpipe supply ends on %s', (kind) => {
  const { game, target, frame, advance } = street('W08');
  if (kind === 'wall') game.map.tiles[cellAt(0, 3)].solid = true;
  if (kind === 'dry') game.player.water = 3.1;
  advance(10);
  const hp = target.hp;
  if (kind === 'release') frame.held = false;
  if (kind === 'swap') frame.selected = false;
  advance(20);
  const flowTicks = kind === 'release' || kind === 'swap' ? 5 : 0;
  expect(game.liters).toBeCloseTo(3 + (8 * flowTicks) / 60);
  if (flowTicks) {
    expect(target.hp).toBeLessThan(hp);
    expect(target.capacity - target.hp).toBeCloseTo((flowTicks * game.rules.mechanic.W08.damage) / 60);
  } else expect(target.hp).toBe(target.capacity);
});

test('swiveling launches a new heading; released packets still strike along their original bearing', () => {
  const { game, target, advance, frame } = street('W08');
  Object.assign(target, { x: 4.5, z: 4.5 });
  advance(10);
  frame.aim = { x: 1, z: 0 };
  advance(1);
  frame.aim = { x: -1, z: 0 };
  advance(1);
  frame.selected = false;
  game.player.x = -1;
  advance(3);
  expect(target.hp).toBe(target.capacity);
  advance(3);
  expect(target.capacity - target.hp).toBeCloseTo(game.rules.mechanic.W08.damage / 60);
  expect(target.vx).toBeGreaterThan(0);
});

test('ending an encounter removes already paid airborne Standpipe packets', () => {
  const { target, frame, mechanic, ctx, advance } = street('W08');
  target.z = 8.5;
  advance(8);
  frame.selected = false;
  mechanic.endWave!(ctx);
  advance(10);
  expect(target.hp).toBe(target.capacity);
});

const bolt = { x: 0.5, z: 5, dx: 0, dz: -1, travel: 1, mass: 0.1, speed: 9 };
test('F5 one hostile bolt wins a simultaneous bot crossing; no second discharge', () => {
  const { game, target, frame, advance, mechanic, ctx } = street('W09');
  advance(6);
  frame.selected = false;
  mechanic.preMove!(ctx, frame);
  target.z = 4.6;
  mechanic.fire!(ctx, frame);
  expect(mechanic.intercept!(ctx, { ...bolt, returned: true })).toBe(false);
  expect(mechanic.intercept!(ctx, { ...bolt, x: 1.6 })).toBe(false);
  expect(mechanic.intercept!(ctx, bolt)).toBe(true);
  mechanic.settle!(ctx, frame);
  expect(mechanic.intercept!(ctx, bolt)).toBe(false);
  expect(target.hp).toBe(target.capacity);
  advance(1);
  expect(target.capacity - target.hp).toBeCloseTo(36);
  expect(game.liters).toBe(10);
});

test('F5 a crossing without a bolt spends the curtain, but cannot strike through a wall', () => {
  for (const blocked of [false, true]) {
    const { game, target, frame, advance, mechanic, ctx } = street('W09');
    advance(6);
    if (blocked) game.map.tiles[cellAt(0, 5)].solid = true;
    mechanic.preMove!(ctx, frame);
    mechanic.fire!(ctx, frame);
    target.z = 4.7;
    mechanic.settle!(ctx, frame);
    expect(mechanic.intercept!(ctx, bolt)).toBe(false);
    expect(target.hp).toBe(target.capacity);
    advance(1);
    expect(target.capacity - target.hp).toBeCloseTo(36);
  }
});

test('A forward discharge cannot pass through a wall to the bot behind it', () => {
  const { game, target, advance, mechanic, ctx, frame } = street('W09');
  advance(6);
  frame.selected = false;
  expect(mechanic.intercept!(ctx, bolt)).toBe(true);
  game.map.tiles[cellAt(0, 5)].solid = true;
  advance(10);
  expect(target.hp).toBe(target.capacity);
});

test('Gate discharges once after 48 ticks, even across a swap', () => {
  for (const tick of [52, 53]) {
    const { game, target, advance, mechanic, ctx, frame } = street('W09');
    game.levels.recycle = 1;
    advance(1);
    frame.selected = false;
    advance(tick);
    expect(mechanic.intercept!(ctx, bolt)).toBe(tick === 52);
    advance(10);
    expect(target.capacity - target.hp).toBeCloseTo(36);
    expect(game.liters).toBeCloseTo(10 * 0.88);
  }
});

for (const id of ['W07', 'W08', 'W09'] as const) {
  test(`${id} sustains paid fire on an open street at close and long range`, () => {
    for (const range of [2, 4, 8]) {
      const { game, target, input } = calibration();
      game.scenery.restore([]);
      game.player.z = target.z - range;
      for (let z = game.player.z; z <= target.z; z++) {
        game.map.tiles[cellAt(target.x, z)].solid = false;
      }
      game.player.nozzle = id;
      input.aim = target;
      for (let tick = 0; tick < 360; tick++) game.step(STEP, input);
      const damage = target.capacity - target.hp;
      expect(damage / 6).toBeGreaterThanOrEqual(24);
      expect(damage / 6).toBeLessThanOrEqual(38);
      expect(damage / game.liters).toBeGreaterThanOrEqual(3);
      expect(damage / game.liters).toBeLessThanOrEqual(5);
    }
  });

  test(`${id} can strike an exposed coupling`, () => {
    const session = new TrialSession(fixture('F7', { variant: 'receiver-2-exposed' }));
    session.game.player.nozzle = id;
    const face = session.game.receiver!.couplings[1];
    const before = face.hp;
    for (let tick = 0; tick < 60; tick++) session.advance(scriptedInput(session));
    expect(face.hp).toBeLessThan(before);
  });

  test(`${id} hits the nearer device instead of the bot behind it`, () => {
    const { ctx, target, advance } = street(id);
    const device = {
      id: 501,
      source: 'A04' as const,
      owner: target.id,
      x: 0.5,
      z: 2,
      radius: 0.25,
      hp: 100,
      remaining: 90,
    };
    ctx.devices.push(device);
    advance(15);
    expect(device.hp).toBeLessThan(100);
    expect(target.hp).toBe(target.capacity);
  });
}
