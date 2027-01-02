import { expect, test } from 'bun:test';
import {
  FULL_RUST,
  GRIND_WINDOW,
  RUST_HOLD,
  RUST_STUN,
  isFullyRusted,
  ramFinisherTarget,
  rustSlow,
  rustStrength,
} from '../corrosion';
import { DEPTH, WIDTH, cellAt } from '../grid';
import { effectiveHardness, enemyHardness, hardnessDamageScale } from '../hardness';
import type { Enemy, EnemyKind, Point, Tile } from '../model';
import { SOAK_BURST_SECONDS, WET_REFRESH_SECONDS, soakSeconds } from '../soak';
import type { Frame } from './behavior';
import type { CombatContext, Footprint, Status } from './contracts';
import { entries } from './water-lines';

interface Spec {
  hp: number;
  radius: number;
  mass: number;
}

const SPECS: Record<string, Spec> = {
  clerk: { hp: 20, radius: 0.39, mass: 1 },
  courier: { hp: 18, radius: 0.34, mass: 0.77 },
  sludge: { hp: 21, radius: 0.46, mass: 0.8 },
  inspector: { hp: 45, radius: 0.42, mass: 1.3 },
  drone: { hp: 32, radius: 0.45, mass: 1.2 },
  dozer: { hp: 92, radius: 0.62, mass: 4 },
  developer: { hp: 80, radius: 0.63, mass: 3.8 },
  permit: { hp: 180, radius: 0.87, mass: 7 },
};
const FOAM_TUNE = {
  M22: { radius: 2.6, slow: 57 },
  M23: { length: 6, angle: 0.5, slow: 57 },
  M24: { length: 10, width: 1.5, slow: 57 },
  M25: { power: 0.5, area: 2, growth: 8, slow: 57 },
} as const;

type TestEnemy = Enemy & {
  vx: number;
  vz: number;
  rustHold?: number;
  rustStunned?: boolean;
  target?: unknown;
  threat?: unknown;
  impact?: unknown;
  roll?: unknown;
};
type BossTarget = CombatContext['bossTargets'][number];
interface Rect {
  x1: number;
  x2: number;
  z1: number;
  z2: number;
}

function values(id: keyof typeof entries) {
  return Object.fromEntries(
    Object.entries(entries[id].tuning).map(([key, knob]) => [key, knob.shipped]),
  ) as Record<string, number>;
}

function rayBox(px: number, pz: number, ux: number, uz: number, length: number, box: Rect) {
  let low = 0,
    high = length;
  for (const [origin, direction, min, max] of [
    [px, ux, box.x1, box.x2],
    [pz, uz, box.z1, box.z2],
  ] as const) {
    if (Math.abs(direction) < 1e-9) {
      if (origin < min || origin > max) return Infinity;
      continue;
    }
    const a = (min - origin) / direction;
    const b = (max - origin) / direction;
    low = Math.max(low, Math.min(a, b));
    high = Math.min(high, Math.max(a, b));
    if (low > high) return Infinity;
  }
  return low;
}

function arena(source: keyof typeof entries) {
  let tick = 0;
  const player = { x: 0, z: 0, water: 100, mutator: 'standard' };
  const tiles: Tile[] = Array.from({ length: WIDTH * DEPTH }, (_, i): Tile => {
    const x = (i % WIDTH) - WIDTH / 2 + 0.5;
    const z = Math.floor(i / WIDTH) - DEPTH / 2 + 0.5;
    return { x, z, ground: 'road', dirt: 0, wet: 0, claimed: false, solid: false };
  });
  const cancelled: number[] = [];
  const game = {
    levels: { force: 0, recycle: 0 },
    survivors: { rank: { abrasion: 0, rust: 0 }, grinding: false },
    map: { tiles },
    fight: { threats: { cancel: (id: number) => cancelled.push(id) } },
  };
  const units: TestEnemy[] = [];
  const bossTargets: BossTarget[] = [];
  const statuses = new Map<number, Status>();
  const effects: Footprint[] = [];
  const signals: { kind: string; at: Point; strength?: number }[] = [];
  const observations: { source: string; targetId: number | string; status?: string }[] = [];
  const boxes: Rect[] = [];
  let nextId = 1;

  const douse = (unit: Enemy, exposure: number) => {
    if (unit.hp <= 0 || exposure <= 0) return;
    if (unit.wet > 0) {
      unit.wet = Math.max(unit.wet, Math.min(1, unit.wet + exposure / WET_REFRESH_SECONDS));
      return;
    }
    const next = Math.min(1, (unit.soak ?? 0) + exposure / soakSeconds(SPECS[unit.kind].mass));
    if (next >= 1) {
      unit.soak = 1;
      unit.wet = 1;
    } else unit.soak = next;
  };
  const blockedAt = (x: number, z: number, radius: number) =>
    boxes.some((box) => {
      const cx = Math.max(box.x1, Math.min(box.x2, x));
      const cz = Math.max(box.z1, Math.min(box.z2, z));
      return Math.hypot(x - cx, z - cz) <= radius;
    });
  const slide = (at: Point, dx: number, dz: number, radius: number) => {
    if (!blockedAt(at.x + dx, at.z, radius)) at.x += dx;
    if (!blockedAt(at.x, at.z + dz, radius)) at.z += dz;
  };
  const clip = (from: Point, to: Point) => {
    const dx = to.x - from.x,
      dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    if (!length) return 0;
    const ux = dx / length,
      uz = dz / length;
    let best = length;
    for (const box of boxes) {
      const hit = rayBox(from.x, from.z, ux, uz, length, box);
      if (hit < best) best = hit;
    }
    return best;
  };
  const rules = {
    mechanic: { W01: values('W01'), W02: values('W02'), W03: values('W03'), ...FOAM_TUNE },
    enemy: Object.fromEntries(Object.entries(SPECS).map(([kind, spec]) => [kind, spec])),
  } as unknown as CombatContext['rules'];
  const ctx = {
    get tick() {
      return tick;
    },
    get player() {
      return player;
    },
    rules,
    game,
    slot: 0,
    units,
    bossTargets,
    lights: [],
    covers: [],
    bolts: [],
    devices: [],
    observe: {
      emit: (source: string, targetId: number | string, detail: unknown) => {
        const status =
          detail && typeof detail === 'object' && 'status' in detail && typeof detail.status === 'string'
            ? detail.status
            : undefined;
        observations.push({ source, targetId, status });
      },
    },
    modifiers: { walk: 1, drift: 1, recoil: 1, ram: 1, guard: 0, waspDisabled: false },
    statuses,
    status(unit: Enemy) {
      let state = statuses.get(unit.id);
      if (!state) statuses.set(unit.id, (state = {}));
      return state;
    },
    spend(liters: number) {
      if (liters > player.water) return false;
      player.water -= liters;
      return true;
    },
    wet(unit: Enemy, exposure: number) {
      douse(unit, exposure);
    },
    hit(
      target: TestEnemy | BossTarget,
      damage: number,
      _source: string,
      push = 0,
      from: Point = player,
    ) {
      if (target.hp <= 0) return;
      target.hp -= damage;
      if (!('kind' in target)) return;
      douse(target, SOAK_BURST_SECONDS);
      if (push) {
        const dx = target.x - from.x,
          dz = target.z - from.z;
        const d = Math.max(0.1, Math.hypot(dx, dz));
        const mass = SPECS[target.kind].mass;
        target.vx += (dx * push) / (d * mass);
        target.vz += (dz * push) / (d * mass);
      }
    },
    move(target: Point, dx: number, dz: number, radius: number) {
      slide(target, dx, dz, radius);
    },
    clip,
    visible(from: Point, to: Point) {
      const gap = Math.hypot(to.x - from.x, to.z - from.z);
      return !gap || clip(from, to) >= gap - 1e-8;
    },
    effect(mark: Footprint) {
      effects.push(mark);
    },
    signal(kind: string, at: Point, strength?: number) {
      signals.push({ kind, at: { x: at.x, z: at.z }, strength });
    },
  } as unknown as CombatContext;
  const fitting = entries[source].behavior.create();
  const aim = { x: 0, z: -1 };
  const frame: Frame = {
    input: { x: 0, z: 0, aim, spray: true, burst: false, pulse: false },
    aim,
    held: false,
    selected: false,
    paid: false,
    rank: 1,
  };
  const spawn = (kind: EnemyKind, x: number, z: number) => {
    const spec = SPECS[kind];
    const unit: TestEnemy = {
      id: nextId++,
      kind,
      hp: spec.hp,
      capacity: spec.hp,
      livery: 0,
      facing: 0,
      wet: 0,
      windup: 0,
      x,
      z,
      vx: 0,
      vz: 0,
    };
    units.push(unit);
    return unit;
  };
  const step = (move?: () => void, hold = false) => {
    let keep = 0;
    for (const mark of effects) if (--mark.remaining > 0) effects[keep++] = mark;
    effects.length = keep;
    frame.selected = frame.held = hold;
    frame.paid = false;
    fitting.preMove?.(ctx, frame);
    for (const unit of units) {
      if (unit.hp <= 0 || (!unit.vx && !unit.vz)) continue;
      slide(unit, unit.vx / 60, unit.vz / 60, SPECS[unit.kind].radius);
      unit.vx *= 1 - 6 / 60;
      unit.vz *= 1 - 6 / 60;
    }
    fitting.fire?.(ctx, frame);
    move?.();
    fitting.settle?.(ctx, frame);
    frame.selected = frame.held = false;
    tick++;
  };
  const run = (count: number, hold = false) => {
    for (let i = 0; i < count; i++) step(undefined, hold);
  };
  const lines = (id: 'W01' | 'W02' = 'W01') =>
    effects.filter((mark) => mark.source === id && mark.shape === 'line' && mark.remaining > 0);
  return {
    ctx,
    frame,
    fitting,
    player,
    game,
    units,
    bossTargets,
    effects,
    signals,
    observations,
    boxes,
    tiles,
    cancelled,
    spawn,
    step,
    run,
    lines,
    get tick() {
      return tick;
    },
  };
}

interface WallCaster {
  player: { mutator: string };
  effects: Footprint[];
  step(move?: () => void, hold?: boolean): void;
}

function castWall(a: WallCaster, mutator?: string) {
  if (mutator) a.player.mutator = mutator;
  a.step(undefined, true);
  let guard = 0;
  while (!a.effects.some((mark) => mark.source === 'W01' && mark.duration > 1) && guard++ < 40) a.step();
  const wall = a.effects.find((mark) => mark.source === 'W01' && mark.duration > 1);
  expect(wall).toBeDefined();
  return wall!;
}

test('Foam Loom wall grows from the impact instead of appearing full-size and slows by 50%', () => {
  const a = arena('W01');
  const bot = a.spawn('clerk', 0, -4);
  bot.hp = bot.capacity = 100;
  a.step(undefined, true);
  let guard = 0;
  while (!a.lines().length && guard++ < 30) a.step();
  const wall = a.lines()[0];
  expect(wall).toBeDefined();
  expect(entries.W01.tuning.slow.shipped).toBe(50);
  expect(a.ctx.status(bot).slow).toBe(0.5);
  expect(a.ctx.status(bot).slowUntil).toBeGreaterThan(a.tick);
  const span = () => Math.hypot(wall.end.x - wall.x, wall.end.z - wall.z);
  expect(span()).toBeCloseTo(0, 5);
  let previous = span();
  let ticks = 0;
  const growth = entries.W01.tuning.growth.shipped;
  const full = entries.W01.tuning.span.shipped;
  while (span() < full - 1e-6 && ticks < 80) {
    a.step();
    ticks++;
    const current = span();
    expect(current).toBeGreaterThanOrEqual(previous - 1e-9);
    expect(current).toBeLessThanOrEqual(full + 1e-6);
    previous = current;
  }
  expect(ticks).toBe(growth);
  expect(span()).toBeCloseTo(full, 5);
  expect((wall.x + wall.end.x) / 2).toBeCloseTo(0, 5);
  expect(wall.duration).toBe(300);
  expect(wall.radius * 2).toBeCloseTo(entries.W01.tuning.thickness.shipped, 5);
  expect(wall.radius * 2).toBeCloseTo(0.75, 5);
  expect(wall.z).toBeCloseTo(-4 + SPECS.clerk.radius + entries.W01.tuning.width.shipped, 1);
  expect(bot.hp).toBe(100 - entries.W01.tuning.damage.shipped);
  expect(bot.wet).toBe(1);
});

test('Foam Loom wall growth stays anchored to each cast source position', () => {
  const a = arena('W01');
  a.player.x = 2;
  a.step(undefined, true);
  let guard = 0;
  while (!a.lines().length && guard++ < 30) a.step();
  const first = a.lines()[0];
  a.run(entries.W01.tuning.growth.shipped);
  expect((first.x + first.end.x) / 2).toBeCloseTo(2, 5);
  a.player.x = -1;
  a.step(undefined, true);
  guard = 0;
  while (a.lines().length < 2 && guard++ < 30) a.step();
  expect(a.lines()).toHaveLength(2);
  const second = a.lines().find((mark) => mark !== first)!;
  expect((second.x + second.end.x) / 2).toBeCloseTo(-1, 5);
});

test('Enemies are slowed and soaked only once the growing wall reaches them', () => {
  const a = arena('W01');
  const near = a.spawn('clerk', 1.5, -entries.W01.tuning.reach.shipped);
  const far = a.spawn('clerk', 5.5, -entries.W01.tuning.reach.shipped);
  a.step(undefined, true);
  let guard = 0;
  while (!a.lines().length && guard++ < 30) a.step();
  expect(a.ctx.status(near).slowUntil).toBeUndefined();
  expect(a.ctx.status(far).slowUntil).toBeUndefined();
  expect(near.wet + (near.soak ?? 0)).toBe(0);
  expect(far.wet + (far.soak ?? 0)).toBe(0);
  a.run(10);
  expect(a.ctx.status(near).slow).toBe(0.5);
  expect(near.wet + (near.soak ?? 0)).toBeGreaterThan(0);
  expect(a.ctx.status(far).slowUntil).toBeUndefined();
  expect(far.wet + (far.soak ?? 0)).toBe(0);
  a.run(entries.W01.tuning.growth.shipped - 10);
  expect(a.ctx.status(far).slow).toBe(0.5);
  expect(far.wet + (far.soak ?? 0)).toBeGreaterThan(0);
});

test('Foam wall clips to the road and the bubble pops on obstacles or at max range', () => {
  const growth = entries.W01.tuning.growth.shipped;
  const clipped = arena('W01');
  clipped.boxes.push({ x1: -3, x2: -2, z1: -12, z2: 2 }, { x1: 2, x2: 3, z1: -12, z2: 2 });
  clipped.step(undefined, true);
  clipped.run(20 + growth);
  const wall = clipped.lines()[0];
  expect([wall.x, wall.end.x].sort((x, z) => x - z)).toEqual([-2, 2]);

  const blocked = arena('W01');
  blocked.boxes.push({ x1: -5, x2: 5, z1: -6, z2: -5 });
  blocked.step(undefined, true);
  blocked.run(20 + growth);
  expect(blocked.lines()).toHaveLength(1);
  expect(blocked.lines()[0].z).toBeCloseTo(-5, 2);

  const open = arena('W01');
  open.step(undefined, true);
  open.run(20 + growth);
  expect(open.lines()).toHaveLength(1);
  expect(open.lines()[0].z).toBeCloseTo(-entries.W01.tuning.reach.shipped, 2);
});

test('Foam slows and soaks bots standing inside its thickness, catches crossings, and decays after 5 s', () => {
  const a = arena('W01');
  a.step(undefined, true);
  let guard = 0;
  while (!a.lines().length && guard++ < 30) a.step();
  const wall = a.lines()[0];
  a.run(entries.W01.tuning.growth.shipped);
  const half = wall.radius;
  const inside = a.spawn('clerk', 1, wall.z + half + SPECS.clerk.radius * 0.5);
  const outside = a.spawn('clerk', -1, wall.z + half + SPECS.clerk.radius + 0.1);
  const crossingBot = a.spawn('courier', 2, wall.z + 1.8);
  a.step(() => {
    crossingBot.z = wall.z - 1.8;
  });
  expect(a.ctx.status(inside).slow).toBe(0.5);
  expect(a.ctx.status(inside).slowUntil).toBe(a.tick + 36);
  expect(inside.soak ?? 0).toBeGreaterThan(0);
  expect(a.ctx.status(outside).slowUntil).toBeUndefined();
  expect(outside.wet + (outside.soak ?? 0)).toBe(0);
  expect(a.ctx.status(crossingBot).slow).toBe(0.5);
  expect(crossingBot.wet + (crossingBot.soak ?? 0)).toBeGreaterThan(0);

  const deadline = a.ctx.status(inside).slowUntil!;
  a.run(20);
  expect(inside.wet).toBe(1);
  expect(a.ctx.status(inside).slowUntil!).toBeGreaterThan(deadline);
  expect(a.ctx.status(inside).slowUntil!).toBe(a.tick + 36);

  a.run(280);
  expect(a.lines()).toHaveLength(0);
  expect(wall.remaining).toBe(0);
  const late = a.spawn('clerk', 0, wall.z);
  a.run(2);
  expect(a.ctx.status(late).slowUntil).toBeUndefined();
  expect(late.wet + (late.soak ?? 0)).toBe(0);
});

test('Round Foam (M22) expands a circular patch from the impact with base slow', () => {
  const a = arena('W01');
  a.player.mutator = 'M22';
  const bot = a.spawn('clerk', 2, -entries.W01.tuning.reach.shipped);
  a.step(undefined, true);
  let guard = 0;
  while (!a.effects.some((mark) => mark.source === 'W01' && mark.duration > 1) && guard++ < 30) a.step();
  const wall = a.effects.find((mark) => mark.source === 'W01' && mark.duration > 1)!;
  expect(wall.shape).toBe('disk');
  expect(wall.duration).toBe(300);
  expect(wall.radius).toBeCloseTo(0, 5);
  a.run(5);
  expect(wall.radius).toBeGreaterThan(0);
  expect(wall.radius).toBeLessThan(FOAM_TUNE.M22.radius);
  expect(a.ctx.status(bot).slowUntil).toBeUndefined();
  expect(bot.wet + (bot.soak ?? 0)).toBe(0);
  a.run(entries.W01.tuning.growth.shipped - 5);
  expect(wall.radius).toBeCloseTo(FOAM_TUNE.M22.radius, 5);
  expect(Math.hypot(wall.end.x - wall.x, wall.end.z - wall.z)).toBeCloseTo(0, 5);
  expect(a.ctx.status(bot).slow).toBe(0.57);
  expect(bot.wet + (bot.soak ?? 0)).toBeGreaterThan(0);
});

test('Cone Foam (M23) stays narrow at the source and widens away from the player', () => {
  const a = arena('W01');
  a.player.mutator = 'M23';
  const far = a.spawn('clerk', 0, -15);
  const wide = a.spawn('clerk', 2.5, -15);
  const side = a.spawn('clerk', 2.5, -10.6);
  a.step(undefined, true);
  let guard = 0;
  while (!a.lines().length && guard++ < 30) a.step();
  const wall = a.lines()[0];
  expect(wall.shape).toBe('line');
  expect(Math.hypot(wall.end.x - wall.x, wall.end.z - wall.z)).toBeCloseTo(0, 5);
  expect(wall.radius).toBeCloseTo(0, 5);
  a.run(5);
  const length = Math.hypot(wall.end.x - wall.x, wall.end.z - wall.z);
  expect(length).toBeGreaterThan(0);
  expect(length).toBeLessThan(FOAM_TUNE.M23.length);
  expect(wall.radius / length).toBeCloseTo(Math.tan(FOAM_TUNE.M23.angle), 5);
  expect(a.ctx.status(far).slowUntil).toBeUndefined();
  a.run(entries.W01.tuning.growth.shipped - 5);
  expect(wall.end.x).toBeCloseTo(0, 5);
  expect(wall.end.z).toBeCloseTo(-entries.W01.tuning.reach.shipped - FOAM_TUNE.M23.length, 5);
  expect(wall.radius).toBeCloseTo(Math.tan(FOAM_TUNE.M23.angle) * FOAM_TUNE.M23.length, 5);
  expect(a.ctx.status(far).slow).toBe(0.57);
  expect(a.ctx.status(wide).slow).toBe(0.57);
  expect(a.ctx.status(side).slowUntil).toBeUndefined();
  expect(side.wet + (side.soak ?? 0)).toBe(0);
});

test('Narrow Strip (M24) grows a long strip along the aim from the source', () => {
  const a = arena('W01');
  a.player.mutator = 'M24';
  const bot = a.spawn('clerk', 0, -14);
  const aside = a.spawn('clerk', 2, -entries.W01.tuning.reach.shipped);
  a.step(undefined, true);
  let guard = 0;
  while (!a.lines().length && guard++ < 30) a.step();
  const wall = a.lines()[0];
  expect(wall.shape).toBe('line');
  expect(wall.radius * 2).toBeCloseTo(FOAM_TUNE.M24.width, 5);
  expect(Math.hypot(wall.end.x - wall.x, wall.end.z - wall.z)).toBeCloseTo(0, 5);
  a.run(5);
  const span = Math.hypot(wall.end.x - wall.x, wall.end.z - wall.z);
  expect(span).toBeGreaterThan(0);
  expect(span).toBeLessThan(FOAM_TUNE.M24.length);
  expect((wall.z + wall.end.z) / 2).toBeCloseTo(-entries.W01.tuning.reach.shipped, 5);
  expect(a.ctx.status(bot).slowUntil).toBeUndefined();
  a.run(entries.W01.tuning.growth.shipped - 5);
  const zs = [wall.z, wall.end.z].sort((a, b) => a - b);
  expect(zs[1] - zs[0]).toBeCloseTo(FOAM_TUNE.M24.length, 5);
  expect(zs[0]).toBeCloseTo(-entries.W01.tuning.reach.shipped - FOAM_TUNE.M24.length / 2, 5);
  expect(zs[1]).toBeCloseTo(-entries.W01.tuning.reach.shipped + FOAM_TUNE.M24.length / 2, 5);
  expect(a.ctx.status(bot).slow).toBe(0.57);
  expect(bot.wet + (bot.soak ?? 0)).toBeGreaterThan(0);
  expect(a.ctx.status(aside).slowUntil).toBeUndefined();
  expect(aside.wet + (aside.soak ?? 0)).toBe(0);
});

test('Diluted Foam (M25) soaks at half strength, spreads faster, and claims twice the Round area in tiles', () => {
  const a = arena('W01');
  a.player.mutator = 'M25';
  const reach = entries.W01.tuning.reach.shipped;
  const bot = a.spawn('clerk', 3, -reach);
  const blocked = a.tiles[cellAt(1, -reach - 1)];
  blocked.solid = true;
  a.step(undefined, true);
  let guard = 0;
  while (!a.effects.some((mark) => mark.source === 'W01' && mark.duration > 1) && guard++ < 30) a.step();
  const wall = a.effects.find((mark) => mark.source === 'W01' && mark.duration > 1) as Footprint & {
    cells?: Point[];
  };
  const target = Math.round(FOAM_TUNE.M25.area * Math.PI * FOAM_TUNE.M22.radius ** 2);
  expect(target).toBe(42);
  expect(wall.shape).toBe('disk');
  expect(wall.duration).toBe(300);
  expect(wall.cells).toHaveLength(1);
  expect(a.ctx.status(bot).slowUntil).toBeUndefined();
  const counts: number[] = [];
  for (let i = 0; i < 40; i++) {
    a.step();
    counts.push(wall.cells!.length);
  }
  expect(counts.some((count) => count > 1 && count < target)).toBeTrue();
  expect(counts.every((count, i) => i === 0 || count >= counts[i - 1])).toBeTrue();
  expect(wall.cells).toHaveLength(target);
  expect(wall.cells!.some((cell) => cell.x === blocked.x && cell.z === blocked.z)).toBeFalse();
  expect(wall.radius).toBeCloseTo(Math.sqrt(target / Math.PI), 5);
  expect(a.ctx.status(bot).slow).toBe(0.57);
  expect(bot.wet + (bot.soak ?? 0)).toBeGreaterThan(0);
  const fresh = a.spawn('clerk', 0.5, -9.5);
  a.step();
  expect(a.ctx.status(fresh).slow).toBe(0.57);
  expect(fresh.soak ?? 0).toBeCloseTo(
    (SOAK_BURST_SECONDS * FOAM_TUNE.M25.power) / 0.6 + 0.5 / 60 / 0.6,
    3,
  );
  expect(fresh.soak ?? 0).toBeLessThan(0.3);
});

test('Foam Loom reach matches stock Needle and without Abrasive Jet foam does not corrode', () => {
  expect(entries.W01.tuning.reach.shipped).toBe(9.42);
  expect(entries.W03.tuning.reach.shipped).toBe(9.42);
  expect(entries.W01.tuning.reach.shipped).toBeCloseTo(7.6 * 1.24, 2);
  expect(entries.W03.tuning.reach.shipped).toBeCloseTo(7.6 * 1.24, 2);
  const a = arena('W01');
  const wall = castWall(a);
  a.run(entries.W01.tuning.growth.shipped);
  expect(wall.duration).toBe(300);
  const bot = a.spawn('clerk', 0, -entries.W01.tuning.reach.shipped);
  a.run(60);
  expect(bot.corrosion ?? 0).toBe(0);
  expect((bot as TestEnemy).rustHold).toBeUndefined();
  expect(a.ctx.status(bot).slow).toBe(0.5);
});

test('Abrasive Jet foam rusts slowly, scales with rank, and adds 0.5 s per rank to the wall', () => {
  const measure = (rank: number) => {
    const a = arena('W01');
    a.game.survivors.rank.abrasion = rank;
    a.game.survivors.rank.rust = 1;
    const wall = castWall(a);
    a.run(entries.W01.tuning.growth.shipped);
    const bot = a.spawn('dozer', 0, -entries.W01.tuning.reach.shipped);
    a.run(60);
    const corrosion = bot.corrosion ?? 0;
    a.run(220);
    return {
      duration: wall.duration,
      corrosion,
      slow: rustSlow(1) * rustStrength(bot.corrosion),
    };
  };
  const one = measure(1);
  const four = measure(4);
  expect(one.duration).toBe(330);
  expect(four.duration).toBe(420);
  // 0.16/s at rank I, +0.015/s per extra rank: 1 s leaves the hull far below
  // rust onset (0.7), and even 4.67 s only lightly corrodes it.
  expect(one.corrosion).toBeCloseTo(0.16, 5);
  expect(four.corrosion).toBeCloseTo(0.205, 5);
  expect(rustStrength(one.corrosion)).toBe(0);
  expect(four.corrosion).toBeGreaterThan(one.corrosion);
  expect(one.corrosion).toBeLessThan(1);
  expect(one.slow).toBeGreaterThan(0);
});

test('Rank 4 Rust Injector foam fully rusts and stuns a hull without enabling the paste finisher', () => {
  const a = arena('W01');
  a.game.survivors.rank.abrasion = 4;
  a.game.survivors.rank.rust = 4;
  const wall = castWall(a);
  a.run(entries.W01.tuning.growth.shipped);
  const bot = a.spawn('dozer', 0, -entries.W01.tuning.reach.shipped);
  bot.hp = bot.capacity = 1000;
  // Keep re-casting from beside the lane so fresh walls overlap the lane
  // without the bubble striking or pushing the hull.
  a.player.x = 3;
  let onset = -1;
  let full = -1;
  let walls = 0;
  for (let tick = 1; tick <= 520; tick++) {
    a.step(undefined, true);
    if (onset < 0 && rustStrength(bot.corrosion) > 0) onset = tick;
    if (full < 0 && isFullyRusted(bot.corrosion)) {
      full = tick;
      walls = a.effects.filter(
        (mark) => mark.source === 'W01' && mark.duration > 1 && mark.remaining > 0,
      ).length;
      break;
    }
  }
  expect(wall.duration).toBe(420);
  expect(onset).toBe(205);
  expect(full).toBe(498);
  expect(walls).toBeGreaterThan(4);
  expect(isFullyRusted(bot.corrosion)).toBeTrue();
  expect(bot.corrosion).toBeCloseTo(FULL_RUST, 5);
  expect((bot as TestEnemy).rustStunned).toBeTrue();
  expect(bot.stun).toBeCloseTo(RUST_STUN, 5);
  expect((bot as TestEnemy).rustHold).toBeCloseTo(RUST_HOLD + 1 / 60, 5);
  expect(ramFinisherTarget(false, 4, 'dozer', bot.corrosion)).toBeFalse();
  const base = enemyHardness('dozer', 4);
  const corrosion = bot.corrosion!;
  const softened = effectiveHardness(base, corrosion);
  expect(softened).toBeLessThan(base);
  const attack = { momentum: 1, width: 0.2, pressure: 1 };
  expect(hardnessDamageScale(base, corrosion, attack)).toBeGreaterThan(
    hardnessDamageScale(base, 0, attack),
  );
  expect(rustSlow(4) * rustStrength(corrosion)).toBeCloseTo(rustSlow(4), 5);
});

test('Grinding Paste foam rusts heavy hulls 1.5x faster, holds the finisher window, and enables the ram finisher', () => {
  const a = arena('W01');
  a.game.survivors.rank.abrasion = 1;
  a.game.survivors.rank.rust = 4;
  a.game.survivors.grinding = true;
  const wall = castWall(a);
  a.run(entries.W01.tuning.growth.shipped);
  expect(wall.duration).toBe(390);
  const reach = entries.W01.tuning.reach.shipped;
  const heavy = a.spawn('dozer', 0, -reach);
  const light = a.spawn('clerk', 0, -reach + 0.3);
  heavy.hp = heavy.capacity = 1000;
  light.hp = light.capacity = 1000;
  a.player.x = 3;
  a.run(120, true);
  expect(heavy.corrosion ?? 0).toBeCloseTo(0.75, 5);
  expect(light.corrosion ?? 0).toBeCloseTo(0.5, 5);
  expect(heavy.corrosion!).toBeGreaterThan(light.corrosion! * 1.4);
  expect(isFullyRusted(heavy.corrosion)).toBeFalse();
  a.run(160, true);
  expect(isFullyRusted(heavy.corrosion)).toBeTrue();
  expect(isFullyRusted(light.corrosion)).toBeFalse();
  expect(heavy.rustHold).toBeCloseTo(GRIND_WINDOW + 1 / 60, 5);
  expect(
    a.signals.filter((signal) => signal.kind === 'splash' && signal.strength === 1.35),
  ).toHaveLength(1);
  expect(ramFinisherTarget(true, 4, 'dozer', heavy.corrosion)).toBeTrue();
  const base = enemyHardness('dozer', 4);
  expect(effectiveHardness(base, heavy.corrosion)).toBeLessThan(base);
  a.run(140, true);
  expect(isFullyRusted(light.corrosion)).toBeTrue();
  expect(light.rustHold).toBeCloseTo(RUST_HOLD + 1 / 60, 5);
  expect(ramFinisherTarget(true, 1, 'clerk', light.corrosion)).toBeFalse();
});

test('Overlapping foam walls apply one corrosion tick per hull per tick', () => {
  const a = arena('W01');
  a.game.survivors.rank.abrasion = 4;
  a.game.survivors.rank.rust = 4;
  a.game.survivors.grinding = true;
  castWall(a);
  a.run(entries.W01.tuning.growth.shipped);
  const reach = entries.W01.tuning.reach.shipped;
  const heavy = a.spawn('dozer', 0, -reach);
  const light = a.spawn('clerk', 0, -reach + 0.3);
  heavy.hp = heavy.capacity = light.hp = light.capacity = 10000;
  a.player.x = 3;
  let maxWalls = 0;
  for (let tick = 0; tick < 120; tick++) {
    a.step(undefined, true);
    const active = a.effects.filter(
      (mark) => mark.source === 'W01' && mark.duration > 1 && mark.remaining > 0,
    ).length;
    if (active > maxWalls) maxWalls = active;
  }
  expect(maxWalls).toBeGreaterThanOrEqual(3);
  // Two seconds of the strongest wall's rate, never multiplied by wall count.
  expect(heavy.corrosion ?? 0).toBeCloseTo(0.4425 * 2, 5);
  expect(light.corrosion ?? 0).toBeCloseTo(0.295 * 2, 5);
  expect(rustStrength(heavy.corrosion)).toBeGreaterThan(0);
  expect(rustStrength(light.corrosion)).toBe(0);
  expect(isFullyRusted(heavy.corrosion)).toBeFalse();
});

test('Foam corrosion takes several seconds to bite and full-rust clerks and dozers', () => {
  const timings = (abrasion: number, grinding: boolean, kind: EnemyKind) => {
    const a = arena('W01');
    a.game.survivors.rank.abrasion = abrasion;
    a.game.survivors.rank.rust = 4;
    a.game.survivors.grinding = grinding;
    castWall(a);
    a.run(entries.W01.tuning.growth.shipped);
    const bot = a.spawn(kind, 0, -entries.W01.tuning.reach.shipped);
    bot.hp = bot.capacity = 100000;
    a.player.x = 3;
    let onset = -1;
    let full = -1;
    for (let tick = 1; tick <= 700; tick++) {
      a.step(undefined, true);
      if (onset < 0 && rustStrength(bot.corrosion) > 0) onset = tick;
      if (full < 0 && isFullyRusted(bot.corrosion)) {
        full = tick;
        break;
      }
    }
    return { onset, full };
  };
  // Ticks at 60 Hz: Abrasive 0.16/s (rank I) and 0.205/s (rank IV) apply equally
  // to both hulls; Grinding 0.25/s (rank I) and 0.295/s (rank IV) give heavies 1.5x.
  expect(timings(1, false, 'clerk')).toEqual({ onset: 263, full: 638 });
  expect(timings(1, false, 'dozer')).toEqual({ onset: 263, full: 638 });
  expect(timings(4, false, 'clerk')).toEqual({ onset: 205, full: 498 });
  expect(timings(4, false, 'dozer')).toEqual({ onset: 205, full: 498 });
  expect(timings(1, true, 'clerk')).toEqual({ onset: 169, full: 408 });
  expect(timings(1, true, 'dozer')).toEqual({ onset: 113, full: 272 });
  expect(timings(4, true, 'clerk')).toEqual({ onset: 143, full: 346 });
  expect(timings(4, true, 'dozer')).toEqual({ onset: 95, full: 231 });
});

test.each(['M22', 'M23', 'M24', 'M25'] as const)(
  '%s receives Abrasive Jet lifetime and foam corrosion',
  (mutator) => {
    const a = arena('W01');
    a.game.survivors.rank.abrasion = 2;
    a.game.survivors.rank.rust = 1;
    const wall = castWall(a, mutator);
    expect(wall.duration).toBe(360);
    a.run(entries.W01.tuning.growth.shipped + (mutator === 'M25' ? 6 : 0));
    const reach = entries.W01.tuning.reach.shipped;
    const bot = a.spawn('clerk', 0, mutator === 'M23' ? -reach - 2 : -reach);
    bot.hp = bot.capacity = 1000;
    a.step();
    expect(a.ctx.status(bot).slow).toBeGreaterThan(0);
    expect(bot.corrosion ?? 0).toBeGreaterThan(0);
  },
);

for (const source of ['W01', 'W02', 'W03'] as const)
  test(`${source} rejects dry fire and honors recycle and cadence`, () => {
    const a = arena(source);
    const { cost, interval } = entries[source].tuning;
    a.player.water = cost.shipped - 1;
    a.step(undefined, true);
    expect(a.frame.paid).toBeFalse();
    expect(a.effects).toHaveLength(0);
    a.game.levels.recycle = 1;
    a.player.water = 100;
    a.step(undefined, true);
    expect(a.frame.paid).toBeTrue();
    expect(a.player.water).toBeCloseTo(100 - cost.shipped * 0.88);
    a.step(undefined, true);
    expect(a.frame.paid).toBeFalse();
    a.run(interval.shipped - 2, true);
    a.step(undefined, true);
    expect(a.frame.paid).toBeTrue();
    expect(a.player.water).toBeCloseTo(100 - cost.shipped * 0.88 * 2);
  });

test('Washboard keeps its legacy ridges and kicks one bot across a ridge', () => {
  const a = arena('W02');
  a.frame.input.x = 1;
  a.step(undefined, true);
  a.frame.input.x = 0;
  a.run(9);
  expect(a.lines('W02').map((mark) => mark.z)).toEqual([-2, -4, -6]);
  const bot = a.spawn('clerk', 0, -1);
  const hp = bot.hp;
  a.step(() => {
    bot.z = -3;
  });
  expect(bot.x).toBeGreaterThan(0);
  expect(bot.hp).toBeLessThan(hp);
  expect(a.lines('W02')).toHaveLength(2);
});

test('Baller grows as it rolls, spins with a rotation hint, and bursts at max range', () => {
  const a = arena('W03');
  const radii: number[] = [];
  const angles: number[] = [];
  const distances: number[] = [];
  const flight = () =>
    a.effects.find((mark) => mark.source === 'W03' && mark.shape === 'ring' && mark.duration === 1);
  const sample = () => {
    const ring = flight();
    if (!ring) return;
    radii.push(ring.radius);
    angles.push(Math.atan2(ring.end.z - ring.z, ring.end.x - ring.x));
    distances.push(Math.hypot(ring.x, ring.z));
    expect(Math.hypot(ring.end.x - ring.x, ring.end.z - ring.z)).toBeCloseTo(ring.radius, 5);
  };
  a.step(undefined, true);
  sample();
  let guard = 0;
  while (!a.signals.some((signal) => signal.kind === 'burst') && guard++ < 40) {
    a.step();
    sample();
  }
  expect(a.signals.filter((signal) => signal.kind === 'burst')).toHaveLength(1);
  expect(radii.length).toBeGreaterThan(15);
  expect(radii.every((radius, i) => i === 0 || radius >= radii[i - 1] - 1e-9)).toBeTrue();
  expect(radii[radii.length - 1]).toBeGreaterThan(radii[0] * 1.8);
  expect(new Set(angles.map((angle) => angle.toFixed(2))).size).toBeGreaterThan(1);
  expect(Math.max(...distances)).toBeCloseTo(entries.W03.tuning.reach.shipped, 1);
  expect(a.effects.some((mark) => mark.source === 'W03' && mark.duration === 8)).toBeTrue();
  a.run(5);
  expect(a.signals.filter((signal) => signal.kind === 'burst')).toHaveLength(1);
});

test('Baller captures a light bot, carries it, and bursts it with light damage', () => {
  const a = arena('W03');
  const bot = a.spawn('clerk', 0, -3);
  const hp = bot.hp;
  a.step(undefined, true);
  let guard = 0;
  while (!a.observations.some((event) => event.status === 'captured') && guard++ < 20) a.step();
  expect(a.observations.filter((event) => event.status === 'captured')).toHaveLength(1);
  expect(a.ctx.status(bot).heldUntil).toBeGreaterThan(a.tick);
  const caught = bot.z;
  a.run(4);
  expect(bot.z).toBeLessThan(caught - 0.8);
  expect(bot.hp).toBe(hp);
  expect(a.ctx.status(bot).heldUntil).toBeGreaterThan(a.tick);
  while (!a.signals.some((signal) => signal.kind === 'burst') && guard++ < 60) a.step();
  expect(a.signals.find((signal) => signal.kind === 'burst')!.at.z).toBeCloseTo(
    -entries.W03.tuning.reach.shipped,
    1,
  );
  expect(bot.hp).toBe(hp - entries.W03.tuning.damage.shipped);
  expect(Math.hypot(bot.vx, bot.vz)).toBeCloseTo(entries.W03.tuning.throw.shipped, 1);
  expect((a.ctx.status(bot).heldUntil ?? 0) <= a.tick).toBeTrue();
});

test('Baller damages active boss targets it rolls over or catches in its burst', () => {
  const a = arena('W03');
  const touched: BossTarget = { id: 1, x: 0, z: -3, radius: 0.7, maxHp: 100, hp: 100, wet: 0 };
  const far: BossTarget = { id: 2, x: 8, z: -9.5, radius: 0.7, maxHp: 100, hp: 100, wet: 0 };
  a.bossTargets.push(touched, far);
  a.step(undefined, true);
  let guard = 0;
  while (!a.signals.some((signal) => signal.kind === 'burst') && guard++ < 40) a.step();
  expect(touched.hp).toBe(100 - entries.W03.tuning.damage.shipped);
  expect(far.hp).toBe(100);
});

test('Baller shoves a heavy bot ahead of it instead of capturing it, then throws it at burst', () => {
  const a = arena('W03');
  const dozer = a.spawn('dozer', 0, -3);
  const hp = dozer.hp;
  const start = dozer.z;
  a.step(undefined, true);
  a.run(8);
  expect(dozer.z).toBeLessThan(start - 0.5);
  expect(dozer.hp).toBe(hp);
  expect(a.ctx.status(dozer).heldUntil).toBeUndefined();
  expect(a.observations.some((event) => event.status === 'pushed')).toBeTrue();
  expect(a.observations.some((event) => event.status === 'captured')).toBeFalse();
  let guard = 0;
  while (!a.signals.some((signal) => signal.kind === 'burst') && guard++ < 60) a.step();
  expect(a.signals.some((signal) => signal.kind === 'burst')).toBeTrue();
  expect(dozer.hp).toBe(hp - entries.W03.tuning.damage.shipped);
  expect(Math.hypot(dozer.vx, dozer.vz)).toBeGreaterThan(2);
  expect(dozer.vz).toBeLessThan(0);
});

test('Baller capture cancels attacks, traps and carries the bot inside the ball, then throws and releases it', () => {
  const a = arena('W03');
  const bot = a.spawn('clerk', 0, -3);
  bot.hp = bot.capacity = 100;
  bot.windup = 0.9;
  (bot as TestEnemy).target = { type: 'player' };
  (bot as TestEnemy).threat = {
    from: { x: bot.x, z: bot.z },
    heading: 0,
    duration: 0.5,
    rays: [{ dx: 0, dz: -1, length: 2 }],
  };
  a.step(undefined, true);
  let guard = 0;
  while (!a.observations.some((event) => event.status === 'captured') && guard++ < 20) a.step();
  expect(a.observations.filter((event) => event.status === 'captured')).toHaveLength(1);
  expect(bot.windup).toBe(0);
  expect((bot as TestEnemy).target).toBeNull();
  expect((bot as TestEnemy).threat).toBeUndefined();
  expect(a.cancelled).toEqual([bot.id]);
  expect(a.ctx.status(bot).heldUntil).toBeGreaterThan(a.tick);
  bot.vx = 10;
  bot.vz = 10;
  const flight = () =>
    a.effects.find((mark) => mark.source === 'W03' && mark.shape === 'ring' && mark.duration === 1);
  a.step();
  expect(bot.vx).toBe(0);
  expect(bot.vz).toBe(0);
  const hp = bot.hp;
  for (let i = 0; i < 4; i++) {
    a.step();
    const ring = flight()!;
    expect(ring).toBeDefined();
    expect(bot.hp).toBe(hp);
    expect(Math.hypot(bot.x - ring.x, bot.z - ring.z)).toBeLessThan(ring.radius);
    expect(a.ctx.status(bot).heldUntil).toBeGreaterThan(a.tick);
  }
  while (!a.signals.some((signal) => signal.kind === 'burst') && guard++ < 60) a.step();
  expect(bot.hp).toBe(hp - entries.W03.tuning.damage.shipped);
  expect(Math.hypot(bot.vx, bot.vz)).toBeCloseTo(entries.W03.tuning.throw.shipped, 1);
  expect((a.ctx.status(bot).heldUntil ?? 0) <= a.tick).toBeTrue();
  const thrownZ = bot.z;
  a.step();
  expect(Math.abs(bot.z - thrownZ)).toBeGreaterThan(0.02);
  expect(a.observations.filter((event) => event.status === 'captured')).toHaveLength(1);
});

test('Baller bursts against a wall and endWave releases every captured bot without a later burst', () => {
  const a = arena('W03');
  a.boxes.push({ x1: -5, x2: 5, z1: -5.2, z2: -4.8 });
  const bot = a.spawn('clerk', 0, -2.5);
  bot.hp = bot.capacity = 100;
  a.step(undefined, true);
  let guard = 0;
  while (!a.observations.some((event) => event.status === 'captured') && guard++ < 30) a.step();
  expect(a.observations.some((event) => event.status === 'captured')).toBeTrue();
  while (!a.signals.some((signal) => signal.kind === 'burst') && guard++ < 40) a.step();
  const burst = a.signals.find((signal) => signal.kind === 'burst')!;
  expect(burst.at.z).toBeGreaterThan(-4.8);
  expect(burst.at.z).toBeLessThan(-3);
  expect(bot.hp).toBe(100 - entries.W03.tuning.damage.shipped);
  expect((a.ctx.status(bot).heldUntil ?? 0) <= a.tick).toBeTrue();

  const b = arena('W03');
  const held = b.spawn('clerk', 0, -3);
  held.hp = held.capacity = 100;
  b.step(undefined, true);
  guard = 0;
  while (!b.observations.some((event) => event.status === 'captured') && guard++ < 30) b.step();
  expect(b.ctx.status(held).heldUntil).toBeGreaterThan(b.tick);
  b.fitting.endWave?.(b.ctx);
  expect((b.ctx.status(held).heldUntil ?? 0) <= b.tick).toBeTrue();
  b.run(30);
  expect(b.signals.some((signal) => signal.kind === 'burst')).toBeFalse();
  expect(held.hp).toBe(100);
});

test('Baller releases a captured bot that dies and still bursts cleanly', () => {
  const a = arena('W03');
  const bot = a.spawn('clerk', 0, -3);
  bot.hp = bot.capacity = 100;
  a.step(undefined, true);
  let guard = 0;
  while (!a.observations.some((event) => event.status === 'captured') && guard++ < 20) a.step();
  bot.hp = 0;
  a.step();
  expect((a.ctx.status(bot).heldUntil ?? 0) <= a.tick).toBeTrue();
  while (!a.signals.some((signal) => signal.kind === 'burst') && guard++ < 60) a.step();
  expect(a.signals.some((signal) => signal.kind === 'burst')).toBeTrue();
  expect(bot.hp).toBe(0);
  expect(a.observations.filter((event) => event.status === 'captured')).toHaveLength(1);
});

test('Baller handles multiple overlapping casts and releases every captured bot', () => {
  const a = arena('W03');
  (a.ctx.rules.mechanic.W03 as { interval: number }).interval = 1;
  const bot = a.spawn('clerk', 0, -3);
  bot.hp = bot.capacity = 1000;
  a.step(undefined, true);
  a.step(undefined, true);
  let guard = 0;
  while (a.signals.filter((signal) => signal.kind === 'burst').length < 2 && guard++ < 80) a.step();
  expect(a.signals.filter((signal) => signal.kind === 'burst')).toHaveLength(2);
  const captured = a.observations.filter((event) => event.status === 'captured');
  expect(captured.length).toBeGreaterThanOrEqual(1);
  expect(captured.length).toBeLessThanOrEqual(2);
  expect((a.ctx.status(bot).heldUntil ?? 0) <= a.tick).toBeTrue();
});
