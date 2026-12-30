import { expect, test } from 'bun:test';
import { Game } from '../game';
import { cellAt } from '../grid';
import type { EnemyKind } from '../model';
import type { Frame } from './behavior';
import { buildDistrict } from './layout';
import { LOCKWORKS } from './lockworks';
import { entries } from './water-lines';

function lane(source: keyof typeof entries) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.map = buildDistrict(LOCKWORKS);
  game.scenery.restore([]);
  game.wave = 11;
  game.phase = 'combat';
  Object.assign(game.player, { x: 4, z: 9.5, water: 100 });
  const ctx = game.combat;
  const fitting = entries[source].behavior.create();
  const aim = { x: 0, z: -1 };
  const frame: Frame = {
    input: { x: 0, z: 0, aim, spray: true, burst: false, pulse: false },
    selected: true,
    held: true,
    aim,
    paid: false,
    rank: 1,
  };
  const tick = (move?: () => void) => {
    frame.paid = false;
    fitting.preMove?.(ctx, frame);
    fitting.fire?.(ctx, frame);
    move?.();
    fitting.settle?.(ctx, frame);
    game.combatTick++;
    frame.selected = false;
    frame.held = false;
  };
  const run = (count: number) => {
    for (let i = 0; i < count; i++) tick();
  };
  const spawn = (x: number, depth: number, kind: EnemyKind = 'clerk') =>
    game.spawnFixture({
      id: `${kind}-${x}-${depth}`,
      kind,
      position: { x: 4 + x, z: 9.5 - depth },
      controller: 'passive',
      variant: 'normal',
      tick: 0,
      count: 1,
      spacing: 0,
      facing: 0,
    });
  const lines = () => game.effects.filter((mark) => mark.shape === 'line' && mark.remaining > 0);
  return {
    game,
    ctx,
    frame,
    spawn,
    lines,
    tick,
    run,
    catchBolt: (depth: number, returned = false) =>
      fitting.intercept!(ctx, { x: 4, z: 9.5 - depth, dx: 0, dz: 1, returned }),
  };
}

test('Foam Loom lands after a swap, sweeps both endpoints and misses the adjacent lane and drone', () => {
  const { game, ctx, spawn, run, tick, lines } = lane('W01');
  const bots = [spawn(-2, 6), spawn(0, 6), spawn(2, 6), spawn(3, 6), spawn(-1, 6, 'drone')];
  run(1);
  game.player.x = 0;
  run(5);
  expect(lines()).toHaveLength(0);
  tick();
  expect(lines()[0]).toMatchObject({ x: 2, z: 4.5, end: { x: 6, z: 4.5 }, duration: 144 });
  tick(() => {
    for (const bot of bots) bot.z += 2;
  });
  for (const bot of bots.slice(0, 3))
    expect(ctx.status(bot)).toMatchObject({ slow: 0.35, slowUntil: ctx.tick + 36 });
  for (const bot of bots.slice(3)) expect(ctx.status(bot).slowUntil).toBeUndefined();
  expect(game.player.water).toBe(90);
});

test('overlapping foam slows once, replaces the oldest strip, and does not refresh on a stationary hull', () => {
  const { ctx, spawn, run, tick, frame, lines } = lane('W01');
  run(48);
  frame.selected = frame.held = true;
  run(7);
  const bot = spawn(1, 6);
  tick(() => {
    bot.z = 4.5;
  });
  const deadline = ctx.tick + 36;
  expect(ctx.status(bot)).toMatchObject({ slow: 0.35, slowUntil: deadline });
  run(40);
  expect(ctx.status(bot).slowUntil).toBe(deadline);
  frame.selected = frame.held = true;
  frame.aim = { x: 1, z: 0 };
  run(7);
  expect(lines()).toHaveLength(2);
  expect(lines()[1].x).toBeCloseTo(9);
});

test('a crossing after 144 active ticks gets no foam; firing beside the lane also misses', () => {
  for (const beside of [false, true]) {
    const { ctx, spawn, run, tick, frame } = lane('W01');
    if (beside) frame.aim = { x: 1, z: 0 };
    run(beside ? 7 : 150);
    const bot = spawn(0, 6);
    tick(() => {
      bot.z += 2;
    });
    expect(ctx.status(bot).slowUntil).toBeUndefined();
  }
});

test('foam lands early and damages only the leading hull', () => {
  const { spawn, run, lines } = lane('W01');
  const near = spawn(0, 3),
    far = spawn(0, 5);
  const hp = near.hp;
  run(7);
  expect(near.hp).toBeLessThan(hp);
  expect(far.hp).toBe(hp);
  expect(lines()[0].z).toBeGreaterThan(near.z);
});

for (const strafe of [-1, 0, 1])
  test(`Washboard locks strafe ${strafe} and spends each ridge once`, () => {
    const { frame, spawn, tick, run, lines } = lane('W02');
    frame.input.x = strafe;
    tick();
    frame.input.x = -1 * strafe;
    run(4);
    expect(lines().map((mark) => mark.z)).toEqual([8.5, 7.5, 6.5]);
    const bot = spawn(0, 4);
    const other = spawn(-1, 5);
    tick(() => {
      bot.z = 7;
      other.z = 7;
    });
    expect(Math.sign(bot.x - 4)).toBe(strafe || 1);
    expect(other.x).toBe(3);
    expect(lines()).toHaveLength(2);
    bot.x = 4;
    tick(() => {
      bot.z = 9;
    });
    expect(lines()).toHaveLength(0);
  });

test('solid cover truncates the Washboard train; expired ridges no longer kick', () => {
  const { game, spawn, run, tick, lines } = lane('W02');
  game.map.tiles[cellAt(4, 7.5)].solid = true;
  run(5);
  expect(lines()).toHaveLength(1);
  game.player.x = 1;
  run(87);
  const bot = spawn(0, 0);
  tick(() => {
    bot.z = 8.5;
  });
  expect(bot.x).toBe(4);
});

test('Safe Passage absorbs two hostile bolts only, never returning fire', () => {
  const { game, tick, catchBolt } = lane('W03');
  tick(() => {
    expect(catchBolt(0.3, true)).toBe(false);
    expect(catchBolt(1.5)).toBe(false);
    expect(catchBolt(0.3)).toBe(true);
    expect(catchBolt(0.5)).toBe(true);
    expect(catchBolt(0.6)).toBe(false);
  });
  tick(() => expect(catchBolt(1)).toBe(false));
  expect(game.player.water).toBe(85);
  expect(game.threats).toHaveLength(0);
});

test('a drum spent on a hull shoves without damage and leaves the next bolt alone', () => {
  const { spawn, run, tick, catchBolt } = lane('W03');
  const bot = spawn(0, 2);
  const { hp, z } = bot;
  run(3);
  expect(bot.hp).toBe(hp);
  expect(bot.z).toBeLessThan(z);
  tick(() => expect(catchBolt(2.5)).toBe(false));
});

for (const source of ['W01', 'W02', 'W03'] as const)
  test(`${source} rejects dry fire and honors recycle and cadence across swaps`, () => {
    const { game, frame, run, tick } = lane(source);
    const { cost, interval } = entries[source].tuning;
    game.player.water = cost.shipped - 1;
    tick();
    expect(frame.paid).toBe(false);
    expect(game.effects).toHaveLength(0);
    game.levels.recycle = 1;
    game.player.water = 100;
    frame.selected = frame.held = true;
    run(interval.shipped - 1);
    frame.selected = frame.held = true;
    tick();
    expect(game.player.water).toBeCloseTo(100 - cost.shipped * 0.88);
    frame.selected = frame.held = true;
    tick();
    expect(game.player.water).toBeCloseTo(100 - cost.shipped * 1.76);
  });
