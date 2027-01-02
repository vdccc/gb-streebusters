import { expect, test } from 'bun:test';
import { STEP, type Game } from '../game';
import { cellAt } from '../grid';
import { calibration } from '../polygon/calibration.test-helper';
import { scriptedInput } from '../polygon/controllers';
import { fixture } from '../polygon/fixtures';
import { TrialSession } from '../polygon/session';
import type { Frame } from './behavior';
import type { Footprint } from './contracts';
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
  input.aim = { x: target.x, z: target.z };
  function advance(ticks: number, each?: () => void) {
    for (let i = 0; i < ticks; i++) {
      game.effects.length = 0;
      frame.paid = false;
      mechanic.preMove?.(ctx, frame);
      mechanic.fire!(ctx, frame);
      mechanic.settle?.(ctx, frame);
      game.combatTick++;
      each?.();
    }
  }
  return { game, target, frame, mechanic, ctx, advance };
}

function open(game: Game, to = 12) {
  for (let z = 0; z <= to; z++) for (let x = -3; x <= 8; x++) game.map.tiles[cellAt(x, z)].solid = false;
}

function aim(frame: Frame, player: { x: number; z: number }, at: { x: number; z: number }) {
  const dx = at.x - player.x,
    dz = at.z - player.z;
  const d = Math.hypot(dx, dz) || 1;
  frame.aim = { x: dx / d, z: dz / d };
  frame.input.aim = { ...at };
}

const oblique = { x: 0.6, z: 0.8 };
const freight = { minX: -1, maxX: 6, minZ: 3, maxZ: 4 };

const SPRINKLER = 'M30';
const TAU = Math.PI * 2;
const FAN_DEFAULTS = { jets: 6, spin: 2.2, damage: 12, reach: 3.5 };

function equipSprinkler(game: Game, knobs: Partial<typeof FAN_DEFAULTS> = {}, present = true) {
  // A test mounts the nozzle handler directly, so set the raw fitting fields.
  const player: { mutator: string } = game.player;
  player.mutator = SPRINKLER;
  const current: { mechanic: Record<string, unknown> } = game.rules;
  const mechanic = { ...current.mechanic };
  if (present) mechanic[SPRINKLER] = { ...FAN_DEFAULTS, ...knobs };
  else delete mechanic[SPRINKLER];
  game.setRules({ ...game.rules, mechanic } as typeof game.rules);
}

function clearing(game: Game, minX: number, maxX: number, minZ: number, maxZ: number) {
  for (let z = minZ; z <= maxZ; z++)
    for (let x = minX; x <= maxX; x++) {
      const cell = cellAt(x, z);
      if (cell >= 0) game.map.tiles[cell].solid = false;
    }
}

function ring(effects: Footprint[], pipe: { x: number; z: number }) {
  return effects
    .filter((m) => m.source === 'W08' && m.id === 2)
    .map((mark) => {
      const raw = Math.atan2(mark.end.z - pipe.z, mark.end.x - pipe.x);
      return {
        mark,
        angle: raw < 0 ? raw + TAU : raw,
        length: Math.hypot(mark.end.x - pipe.x, mark.end.z - pipe.z),
      };
    })
    .sort((a, b) => a.angle - b.angle);
}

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

function activeTick(game: Game) {
  const rule = game.rules.mechanic.W08;
  return Math.ceil(rule.range / (rule.burrow / 60) - 1e-9) + rule.rise;
}

test('Standpipe tunnels under walls and rises at its launch distance within stock Needle reach', () => {
  const { game, target, frame, advance } = street('W08');
  open(game);
  for (let x = -3; x <= 8; x++) game.map.tiles[cellAt(x, 3)].solid = true;
  Object.assign(target, { x: 0.5, z: 8.5 });
  frame.input.aim = { x: 0.5, z: 8.5 };
  const seen: Footprint[] = [];
  advance(16, () => seen.push(...game.effects));
  const markers = seen.filter((m) => m.source === 'W08' && m.id === 0);
  expect(markers.some((m) => m.end.z < 3)).toBe(true);
  expect(markers.some((m) => m.end.z > 4)).toBe(true);
  const pipe = seen.find((m) => m.source === 'W08' && m.id === 1);
  expect(pipe?.end.x).toBeCloseTo(0.5);
  expect(pipe?.end.z).toBeCloseTo(0.5 + game.rules.mechanic.W08.range);
  expect(seen.some((m) => m.source === 'W08' && m.id < 0)).toBe(false);
  expect(target.hp).toBeLessThan(target.capacity);
});

test('Standpipe telegraphs its rise before firing from the landed pipe', () => {
  const { game, target, advance } = street('W08');
  open(game);
  const rule = game.rules.mechanic.W08;
  const active = activeTick(game);
  const seen: Footprint[] = [];
  for (let tick = 1; tick < active; tick++) {
    advance(1, () => seen.push(...game.effects));
    expect(seen.some((m) => m.source === 'W08' && m.id === 1)).toBe(false);
    expect(seen.every((m) => m.source !== 'W08' || m.id === 0)).toBe(true);
    expect(target.hp).toBe(target.capacity);
  }
  advance(1, () => seen.push(...game.effects));
  const pipe = seen.find((m) => m.source === 'W08' && m.id === 1);
  expect(pipe?.end).toMatchObject({ x: 0.5, z: 0.5 + rule.range });
  expect(game.liters).toBeCloseTo(rule.cost + rule.flow / 60, 5);
  expect(target.hp).toBe(target.capacity);
  advance(4);
  expect(target.hp).toBeLessThan(target.capacity);
});

test('Standpipe steers its needle stream to current aim and deals needle-like continuous damage', () => {
  const { game, target, frame, advance } = street('W08');
  open(game);
  const rule = game.rules.mechanic.W08;
  const other = game.spawnFixture({
    id: 'other',
    kind: 'clerk',
    variant: 'normal',
    position: { x: -1.5, z: 6.5 },
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
    controller: 'fixed',
    hp: 100000,
  });
  Object.assign(target, { x: 2.5, z: 6.5 });
  advance(activeTick(game));
  aim(frame, game.player, target);
  const seenA: Footprint[] = [];
  advance(8, () => seenA.push(...game.effects));
  expect(target.hp).toBeLessThan(target.capacity);
  expect(other.hp).toBe(other.capacity);
  expect(seenA.some((m) => m.source === 'W08' && m.id === 2 && m.end.x > 0.5 + 1e-3)).toBe(true);
  const before = target.hp;
  advance(4);
  expect(before - target.hp).toBeCloseTo((4 * rule.damage) / 60, 5);
  aim(frame, game.player, other);
  const seenB: Footprint[] = [];
  advance(8, () => seenB.push(...game.effects));
  expect(other.hp).toBeLessThan(other.capacity);
  expect(seenB.some((m) => m.source === 'W08' && m.id === 2 && m.end.x < 0.5 - 1e-3)).toBe(true);
  const settled = target.hp;
  advance(4);
  expect(target.hp).toBe(settled);
  expect(other.hp).toBeLessThan(other.capacity);
});

test('releasing before the pipe surfaces cancels it without a stream', () => {
  const { game, target, frame, advance } = street('W08');
  open(game);
  const rule = game.rules.mechanic.W08;
  advance(2);
  expect(game.liters).toBeCloseTo(rule.cost, 5);
  frame.held = false;
  advance(15, () => expect(game.effects).toHaveLength(0));
  expect(game.liters).toBeCloseTo(rule.cost, 5);
  expect(target.hp).toBe(target.capacity);
});

test.each(['release', 'swap'] as const)('Standpipe stops on %s and clears pending packets', (kind) => {
  const { game, target, frame, advance } = street('W08');
  open(game);
  advance(activeTick(game) + 8);
  const hp = target.hp;
  const liters = game.liters;
  expect(hp).toBeLessThan(target.capacity);
  if (kind === 'release') frame.held = false;
  else frame.selected = false;
  advance(10, () => expect(game.effects).toHaveLength(0));
  expect(target.hp).toBe(hp);
  expect(game.liters).toBe(liters);
});

test('ending an encounter clears the Standpipe and resets its launch timer', () => {
  const { game, target, frame, mechanic, ctx, advance } = street('W08');
  open(game);
  const rule = game.rules.mechanic.W08;
  Object.assign(target, { x: 0.5, z: 8.5 });
  frame.input.aim = { x: 0.5, z: 8.5 };
  advance(activeTick(game) + 2);
  expect(target.hp).toBe(target.capacity);
  mechanic.endWave!(ctx);
  frame.selected = false;
  advance(10, () => expect(game.effects).toHaveLength(0));
  expect(target.hp).toBe(target.capacity);
  const spent = game.liters;
  frame.selected = true;
  frame.held = true;
  advance(1);
  expect(game.liters).toBeCloseTo(spent + rule.cost, 5);
  expect(game.effects.some((m) => m.source === 'W08' && m.id === 0)).toBe(true);
});

test('a dry Standpipe cuts off with a blocked line and deals no damage', () => {
  const { game, target, advance } = street('W08');
  open(game);
  const rule = game.rules.mechanic.W08;
  game.player.water = rule.cost + 0.05;
  const seen: Footprint[] = [];
  advance(activeTick(game) + 6, () => seen.push(...game.effects));
  expect(target.hp).toBe(target.capacity);
  expect(seen.some((m) => m.source === 'W08' && m.id === -1)).toBe(true);
  expect(game.liters).toBeCloseTo(rule.cost, 5);
});

test('Swivel Standpipe landing plus jet reach equals stock Needle reach', () => {
  const { game } = street('W08');
  const rule = game.rules.mechanic.W08;
  expect(entries.W08.tuning.range.shipped).toBeCloseTo(entries.W08.tuning.jet.shipped, 5);
  expect(entries.W08.tuning.range.shipped + entries.W08.tuning.jet.shipped).toBeCloseTo(7.6 * 1.24, 1);
  expect(rule.range).toBeCloseTo(entries.W08.tuning.range.shipped, 5);
  expect(rule.jet).toBeCloseTo(entries.W08.tuning.jet.shipped, 5);
  expect(rule.range + rule.jet).toBeCloseTo(7.6 * 1.24, 1);
  expect(rule.range + rule.jet).toBeLessThan(10);
  expect(rule.rise).toBeGreaterThan(0);
});

test('Sprinkler keeps the tunnel, rise timing and landing range of the Standpipe', () => {
  const { game, target, frame, advance } = street('W08');
  equipSprinkler(game);
  clearing(game, -6, 7, 0, 16);
  for (let x = -6; x <= 7; x++) game.map.tiles[cellAt(x, 3)].solid = true;
  Object.assign(target, { x: 0.5, z: 8.5 });
  frame.input.aim = { x: 0.5, z: 8.5 };
  const rule = game.rules.mechanic.W08;
  const active = activeTick(game);
  const seen: Footprint[] = [];
  for (let tick = 1; tick < active; tick++) {
    advance(1, () => seen.push(...game.effects));
    expect(seen.some((m) => m.source === 'W08' && m.id === 1)).toBe(false);
    expect(seen.every((m) => m.source !== 'W08' || m.id === 0)).toBe(true);
    expect(target.hp).toBe(target.capacity);
  }
  advance(1, () => seen.push(...game.effects));
  const markers = seen.filter((m) => m.source === 'W08' && m.id === 0);
  expect(markers.some((m) => m.end.z < 3)).toBe(true);
  expect(markers.some((m) => m.end.z > 4)).toBe(true);
  const pipe = seen.find((m) => m.source === 'W08' && m.id === 1);
  expect(pipe?.end.x).toBeCloseTo(0.5);
  expect(pipe?.end.z).toBeCloseTo(0.5 + rule.range);
  expect(game.liters).toBeCloseTo(rule.cost + rule.flow / 60, 5);
  expect(target.hp).toBe(target.capacity);
});

test('Sprinkler fires an evenly spaced radial fan that rotates at its spin rate', () => {
  const { game, target, advance } = street('W08');
  equipSprinkler(game, { jets: 6, spin: 2.2, reach: 2.5 });
  clearing(game, -6, 7, 0, 16);
  Object.assign(target, { x: 0.5, z: 14 });
  const rule = game.rules.mechanic.W08;
  const pipe = { x: 0.5, z: 0.5 + rule.range };
  advance(activeTick(game));
  const first = ring(game.effects, pipe);
  expect(first).toHaveLength(6);
  for (const ray of first) {
    expect(ray.mark.x).toBeCloseTo(pipe.x);
    expect(ray.mark.z).toBeCloseTo(pipe.z);
    expect(ray.length).toBeCloseTo(rule.jet, 5);
  }
  for (let i = 0; i < first.length; i++) {
    const next = i + 1 < first.length ? first[i + 1].angle : first[0].angle + TAU;
    expect(next - first[i].angle).toBeCloseTo(TAU / 6, 5);
  }
  advance(1);
  const second = ring(game.effects, pipe);
  expect(second).toHaveLength(6);
  expect(second[0].angle - first[0].angle).toBeCloseTo(2.2 / 60, 5);
});

test('Sprinkler sweeps enemies around every side of the pipe, including behind it', () => {
  const { game, target, advance } = street('W08');
  equipSprinkler(game, { jets: 6, spin: 4, damage: 7, reach: 2.5 });
  clearing(game, -6, 7, 0, 16);
  const rule = game.rules.mechanic.W08;
  const cx = 0.5;
  const cz = 0.5 + rule.range;
  const spots = [
    { x: cx + 1.5, z: cz },
    { x: cx - 1.5, z: cz },
    { x: cx, z: cz + 1.5 },
    { x: cx, z: cz - 1.5 },
  ];
  Object.assign(target, spots[3]);
  const units = [target];
  for (let i = 0; i < 3; i++) {
    units.push(
      game.spawnFixture({
        id: `fan-${i}`,
        kind: 'clerk',
        variant: 'normal',
        position: spots[i],
        facing: 0,
        tick: 0,
        count: 1,
        spacing: 0,
        controller: 'fixed',
        hp: 100000,
      }),
    );
  }
  advance(activeTick(game) + 60);
  for (const unit of units) expect(unit.hp).toBeLessThan(unit.capacity);
});

test('Sprinkler applies its damage once per hit cooldown rather than every tick', () => {
  const { game, target, advance } = street('W08');
  equipSprinkler(game, { jets: 2, spin: 0.2, damage: 10, reach: 2.5 });
  clearing(game, -6, 7, 0, 16);
  const rule = game.rules.mechanic.W08;
  const cx = 0.5;
  const cz = 0.5 + rule.range;
  Object.assign(target, { x: cx + 1.5, z: cz });
  advance(activeTick(game));
  expect(target.capacity - target.hp).toBeCloseTo(10, 5);
  advance(11);
  expect(target.capacity - target.hp).toBeCloseTo(10, 5);
  advance(1);
  expect(target.capacity - target.hp).toBeCloseTo(20, 5);
});

test.each(['release', 'swap'] as const)('Sprinkler stops on %s and clears its rays', (kind) => {
  const { game, target, frame, advance } = street('W08');
  equipSprinkler(game);
  clearing(game, -6, 7, 0, 16);
  const rule = game.rules.mechanic.W08;
  Object.assign(target, { x: 0.5 + 1.5, z: 0.5 + rule.range });
  advance(activeTick(game) + 20);
  const hp = target.hp;
  const liters = game.liters;
  expect(hp).toBeLessThan(target.capacity);
  expect(game.effects.some((m) => m.source === 'W08' && m.id === 2)).toBe(true);
  if (kind === 'release') frame.held = false;
  else frame.selected = false;
  advance(10, () => expect(game.effects).toHaveLength(0));
  expect(target.hp).toBe(hp);
  expect(game.liters).toBe(liters);
});

test('Sprinkler ends with the wave, clears its fan and resets its launch timer', () => {
  const { game, target, frame, mechanic, ctx, advance } = street('W08');
  equipSprinkler(game);
  clearing(game, -6, 7, 0, 16);
  const rule = game.rules.mechanic.W08;
  Object.assign(target, { x: 0.5 + 1.5, z: 0.5 + rule.range });
  advance(activeTick(game) + 12);
  const hp = target.hp;
  expect(hp).toBeLessThan(target.capacity);
  mechanic.endWave!(ctx);
  frame.selected = false;
  advance(10, () => expect(game.effects).toHaveLength(0));
  expect(target.hp).toBe(hp);
  const spent = game.liters;
  frame.selected = true;
  frame.held = true;
  advance(1);
  expect(game.liters).toBeCloseTo(spent + rule.cost, 5);
  expect(game.effects.some((m) => m.source === 'W08' && m.id === 0)).toBe(true);
});

test('a dry Sprinkler cuts off without a fan or damage', () => {
  const { game, target, advance } = street('W08');
  equipSprinkler(game);
  clearing(game, -6, 7, 0, 16);
  const rule = game.rules.mechanic.W08;
  Object.assign(target, { x: 0.5 + 1.5, z: 0.5 + rule.range });
  game.player.water = rule.cost + 0.05;
  const seen: Footprint[] = [];
  advance(activeTick(game) + 6, () => seen.push(...game.effects));
  expect(target.hp).toBe(target.capacity);
  expect(seen.some((m) => m.source === 'W08' && m.id === -1)).toBe(true);
  expect(seen.some((m) => m.source === 'W08' && m.id === 2)).toBe(false);
  expect(game.liters).toBeCloseTo(rule.cost, 5);
});

test('Sprinkler honours its jet count, spin, reach and damage knobs', () => {
  const { game, target, advance } = street('W08');
  equipSprinkler(game, { jets: 4, spin: 6, damage: 20, reach: 6 });
  clearing(game, -6, 7, -1, 16);
  const rule = game.rules.mechanic.W08;
  const pipe = { x: 0.5, z: 0.5 + rule.range };
  Object.assign(target, { x: 0.5, z: 14 });
  advance(activeTick(game));
  const first = ring(game.effects, pipe);
  expect(first).toHaveLength(4);
  for (const ray of first) expect(ray.length).toBeCloseTo(6, 5);
  for (let i = 0; i < first.length; i++) {
    const next = i + 1 < first.length ? first[i + 1].angle : first[0].angle + TAU;
    expect(next - first[i].angle).toBeCloseTo(TAU / 4, 5);
  }
  advance(1);
  const second = ring(game.effects, pipe);
  expect(second[0].angle - first[0].angle).toBeCloseTo(6 / 60, 5);
  const hitAngle = (6 / 60) * 2;
  Object.assign(target, { x: pipe.x + Math.cos(hitAngle), z: pipe.z + Math.sin(hitAngle) });
  advance(1);
  expect(target.capacity - target.hp).toBeCloseTo(20, 5);
});

test('Sprinkler uses its shipped fan defaults when M30 rules are absent', () => {
  const { game, target, advance } = street('W08');
  equipSprinkler(game, {}, false);
  clearing(game, -6, 7, 0, 16);
  const rule = game.rules.mechanic.W08;
  const pipe = { x: 0.5, z: 0.5 + rule.range };
  Object.assign(target, { x: 0.5, z: 14 });
  advance(activeTick(game));
  const rays = ring(game.effects, pipe);
  expect(rays).toHaveLength(6);
  for (const ray of rays) expect(ray.length).toBeCloseTo(rule.jet, 5);
});

test('Standard Standpipe keeps its steerable needle when M30 knobs are present', () => {
  const { game, target, frame, advance } = street('W08');
  const current: { mechanic: Record<string, unknown> } = game.rules;
  game.setRules({
    ...game.rules,
    mechanic: { ...current.mechanic, M30: { ...FAN_DEFAULTS } },
  } as typeof game.rules);
  clearing(game, -6, 7, 0, 16);
  const rule = game.rules.mechanic.W08;
  const pipe = { x: 0.5, z: 0.5 + rule.range };
  const behind = game.spawnFixture({
    id: 'behind',
    kind: 'clerk',
    variant: 'normal',
    position: { x: pipe.x + 1.5, z: pipe.z },
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
    controller: 'fixed',
    hp: 100000,
  });
  Object.assign(target, { x: pipe.x, z: pipe.z - 2 });
  aim(frame, game.player, target);
  advance(activeTick(game) + 8);
  expect(target.hp).toBeLessThan(target.capacity);
  expect(behind.hp).toBe(behind.capacity);
  expect(
    game.effects
      .filter((m) => m.source === 'W08' && m.id === 2)
      .every((m) => Math.abs(m.end.x - pipe.x) < 1e-3),
  ).toBe(true);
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
    const { game, ctx, target, advance } = street(id);
    if (id === 'W08') {
      open(game);
      Object.assign(target, { x: 0.5, z: 7 });
    }
    const device = {
      id: 501,
      source: 'A04' as const,
      owner: target.id,
      x: 0.5,
      z: id === 'W08' ? 5.8 : 2,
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
