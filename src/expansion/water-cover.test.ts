import { expect, test } from 'bun:test';
import { cellAt } from '../grid';
import { calibration } from '../polygon/calibration.test-helper';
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
    expect(target.capacity - target.hp).toBeCloseTo(hit ? 18 : 0);
    expect(game.liters).toBe(7);
  }
});

test('Gutter Runner splashes a direct hit, with no free launch on switch or dry press', () => {
  const { game, target, frame, advance } = street('W07');
  target.z = 2;
  game.player.water = 6;
  advance(5);
  expect(target.hp).toBe(target.capacity);
  game.player.water = 14;
  advance(3);
  frame.selected = false;
  advance(5);
  frame.selected = true;
  advance(22);
  expect(target.capacity - target.hp).toBeCloseTo(6);
  expect(game.liters).toBe(7);
  advance(1);
  expect(game.liters).toBe(14);
});

test('F4 Standpipe aims from its head around cover; losing the supply is final', () => {
  const { game, target, frame, advance } = street('W08');
  Object.assign(target, { x: 2.5, z: 4.5 });
  game.map.tiles[cellAt(1, 2)].solid = true;
  advance(10);
  expect(target.hp).toBe(target.capacity);
  frame.aim = { x: 1, z: 0 };
  advance(5);
  const hp = target.hp;
  expect(hp).toBeLessThan(target.capacity);
  expect(game.liters).toBeCloseTo(7);
  game.covers.push({ id: 1, kind: 'car', previous: freight, current: freight });
  advance(1);
  game.covers.length = 0;
  advance(12);
  expect(target.hp).toBe(hp);
  expect(game.liters).toBeCloseTo(7);
});

test.each(['wall', 'hull', 'release', 'swap', 'expiry', 'dry'])(
  'Standpipe supply ends on %s',
  (kind) => {
    const { game, target, frame, advance } = street('W08');
    if (kind === 'wall') game.map.tiles[cellAt(0, 3)].solid = true;
    if (kind === 'hull') target.z = 2;
    if (kind === 'dry') game.player.water = 5.1;
    advance(10);
    const hp = target.hp;
    if (kind === 'release') frame.held = false;
    if (kind === 'swap') frame.selected = false;
    advance(100);
    const flowTicks = kind === 'expiry' ? 90 : kind === 'release' || kind === 'swap' ? 5 : 0;
    expect(game.liters).toBeCloseTo(5 + 0.2 * flowTicks);
    if (kind !== 'expiry') expect(target.hp).toBe(hp);
    if (!flowTicks) expect(hp).toBe(target.capacity);
  },
);

const bolt = { x: 0.5, z: 5, dx: 0, dz: -1, travel: 1 };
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
  expect(target.capacity - target.hp).toBeCloseTo(18);
  expect(game.liters).toBe(12);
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
    expect(target.capacity - target.hp).toBeCloseTo(18);
  }
});

test('A forward discharge cannot pass through a wall to the bot behind it', () => {
  const { game, target, advance, mechanic, ctx } = street('W09');
  game.map.tiles[cellAt(0, 5)].solid = true;
  advance(6);
  expect(mechanic.intercept!(ctx, bolt)).toBe(true);
  expect(target.hp).toBe(target.capacity);
});

test('Gate expires 48 ticks from landing and does not recover its price across a swap', () => {
  for (const tick of [52, 53]) {
    const { game, advance, mechanic, ctx, frame } = street('W09');
    game.levels.recycle = 1;
    advance(1);
    frame.selected = false;
    advance(tick);
    expect(mechanic.intercept!(ctx, bolt)).toBe(tick === 52);
    expect(game.liters).toBeCloseTo(12 * 0.88);
  }
});
