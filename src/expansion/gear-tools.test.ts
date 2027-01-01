import { expect, test } from 'bun:test';
import { Game } from '../game';
import { cellAt } from '../grid';
import type { EnemyKind } from '../model';
import type { Frame, Mechanic } from './behavior';
import { entries } from './gear-tools';

function fixture(id: keyof typeof entries, rank = 1) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.phase = 'combat';
  game.scenery.restore([]);
  for (const tile of game.map.tiles) {
    tile.solid = false;
    tile.ground = 'road';
  }
  game.map.taps = [{ x: 0.5, z: 0.5, active: true }];
  const lot = game.map.objectives[0];
  Object.assign(lot, { x: 0.5, z: 3.5, hp: 150, capacity: 150 });
  game.map.objectives = [lot];
  game.refreshRoutes();
  const ctx = game.combat;
  const player = game.player;
  Object.assign(player, { x: 0.5, z: 0.5, tank: 300, water: 100 });
  const tool: Mechanic = entries[id].behavior.create();
  const aim = { x: 1, z: 0 };
  const frame: Frame = {
    input: { x: 1, z: 0, aim, spray: false, burst: false, pulse: false },
    aim,
    rank,
    paid: false,
    held: false,
    selected: true,
  };
  tool.preMove?.(ctx, frame);
  function move(x: number) {
    tool.preMove?.(ctx, frame);
    player.x = x;
    tool.postMove?.(ctx, frame);
  }
  function spawn(kind: EnemyKind, x: number, z = 0.5) {
    return game.spawnFixture({
      id: `${kind}-${x}`,
      kind,
      position: { x, z },
      facing: Math.PI / 2,
      variant: 'normal',
      tick: 0,
      count: 1,
      spacing: 0,
      controller: 'ai',
      hp: 100,
    });
  }
  function strike(loss: number) {
    game.damageObjective(0, loss);
    tool.property!(ctx, 0, loss);
  }
  return { game, player, lot, ctx, tool, frame, move, spawn, strike };
}

for (const [rank, deposit] of [
  [1, 12],
  [2, 18],
  [3, 24],
]) {
  test(`G11 rank ${rank} parks only tap volume and returns the deposit once`, () => {
    const { game, ctx, tool, move, player } = fixture('G11', rank);
    game.survivors.lastDrop = true;
    tool.draw!(ctx, 39);
    move(2.5);
    expect(player.water).toBe(100);
    move(0.5);
    tool.draw!(ctx, 20);
    move(1.5);
    tool.draw!(ctx, 20);
    move(2.5);
    expect(player.water).toBe(100 - deposit);
    expect(game.liters).toBe(0);
    move(5.49);
    move(2.5);
    expect(player.water).toBe(100 - deposit);
    move(5.5);
    move(2.5);
    expect(player.water).toBe(100);
    expect(player.refilling).toBe(false);
    move(5.5);
    move(2.5);
    expect(player.water).toBe(100);
  });
}

test('G11 protects the last liter, discards overflow and never rearms over a live cart', () => {
  const { game, ctx, tool, move, player } = fixture('G11');
  game.survivors.rank.coil = 3;
  player.water = 12;
  tool.draw!(ctx, 40);
  move(2.5);
  expect(player.water).toBe(12);
  move(0.5);
  player.water = 100;
  tool.draw!(ctx, 40);
  move(2.5);
  game.combatTick = 540;
  move(0.5);
  tool.draw!(ctx, 40);
  move(2.5);
  expect(player.water).toBe(88);
  move(5.5);
  player.water = 299;
  move(2.5);
  expect(player.water).toBe(300);
  move(0.5);
  tool.draw!(ctx, 40);
  move(2.5);
  expect(player.water).toBe(288);
  move(5.5);
  game.combatTick += 600;
  move(2.5);
  expect(player.water).toBe(288);
});

test('G12 remembers the last legal street and never cancels a commitment', () => {
  const { game, ctx, tool, move, spawn } = fixture('G12', 2);
  const bot = spawn('clerk', 3.5);
  game.map.tiles[cellAt(1.5, 0.5)].ground = 'garden';
  move(1.5);
  bot.windup = 0.5;
  tool.approach!(ctx, bot);
  expect(ctx.status(bot).lure).toBeUndefined();
  expect(bot.windup).toBe(0.5);
  bot.windup = 0;
  tool.approach!(ctx, bot);
  expect(ctx.status(bot).lure).toEqual({ x: 0.5, z: 0.5 });
  expect(ctx.status(bot).lureUntil).toBe(90);
  const other = spawn('courier', 5.5);
  game.combatTick = 419;
  tool.approach!(ctx, other);
  expect(ctx.status(other).lure).toBeUndefined();
  game.combatTick++;
  tool.approach!(ctx, other);
  expect(ctx.status(other).lureUntil).toBe(510);
});

test('G12 rejects heavies, distant properties and a blocked lure tile', () => {
  const { ctx, tool, game, spawn, lot } = fixture('G12');
  const heavy = spawn('dozer', 3.5);
  const bot = spawn('clerk', 5.5);
  tool.approach!(ctx, heavy);
  expect(ctx.status(heavy).lure).toBeUndefined();
  lot.z = 4.51;
  tool.approach!(ctx, bot);
  expect(ctx.status(bot).lure).toBeUndefined();
  lot.z = 3.5;
  game.map.tiles[cellAt(0.5, 0.5)].solid = true;
  tool.approach!(ctx, bot);
  expect(ctx.status(bot).lure).toBeUndefined();
});

test('G13 uses the last heading and hits the nearest hull only, with Gate but no streak', () => {
  const { game, ctx, tool, frame, spawn } = fixture('G13', 2);
  const heavy = spawn('dozer', 3.5);
  const behind = spawn('clerk', 7.5);
  const lead = spawn('clerk', 6.5);
  heavy.hp = 0;
  game.survivors.rank.gate = 2;
  tool.wreck!(ctx, heavy, 'needle');
  expect(lead.hp).toBe(100);
  for (let i = 0; i < 12; i++) tool.settle!(ctx, frame);
  expect(lead.hp).toBeCloseTo(100 - 18 * 1.24);
  expect(lead.directHit).toBeUndefined();
  expect(behind.hp).toBe(100);
  game.combatTick = 300;
  heavy.facing = 0;
  tool.wreck!(ctx, heavy, 'needle');
  for (let i = 0; i < 12; i++) tool.settle!(ctx, frame);
  expect(lead.hp).toBeCloseTo(100 - 18 * 1.24);
});

test('G13 stops at cover, misses on cooldown and cannot chain another plate', () => {
  const { game, ctx, tool, frame, spawn } = fixture('G13', 3);
  const heavy = spawn('dozer', 3.5);
  const rear = spawn('clerk', 6.5);
  heavy.hp = 0;
  const wall = game.map.tiles[cellAt(5.5, 0.5)];
  tool.wreck!(ctx, heavy, 'needle');
  tool.settle!(ctx, frame);
  wall.solid = true;
  for (let i = 0; i < 12; i++) tool.settle!(ctx, frame);
  expect(rear.hp).toBe(100);
  wall.solid = false;
  game.combatTick = 299;
  tool.wreck!(ctx, heavy, 'needle');
  for (let i = 0; i < 12; i++) tool.settle!(ctx, frame);
  expect(rear.hp).toBe(100);
  game.combatTick++;
  tool.wreck!(ctx, heavy, 'G13');
  for (let i = 0; i < 12; i++) tool.settle!(ctx, frame);
  expect(rear.hp).toBe(100);
  tool.wreck!(ctx, heavy, 'pulse');
  for (let i = 0; i < 12; i++) tool.settle!(ctx, frame);
  expect(rear.hp).toBe(76);
});

test('a wreck plate strikes a late crossing instead of the original target', () => {
  const { ctx, tool, frame, spawn } = fixture('G13');
  const heavy = spawn('dozer', 3.5);
  const lead = spawn('clerk', 5.5);
  const crossing = spawn('clerk', 6.5, 2);
  heavy.hp = 0;
  tool.wreck!(ctx, heavy, 'needle');
  tool.settle!(ctx, frame);
  lead.z = 2;
  crossing.z = 0.5;
  for (let i = 0; i < 12; i++) tool.settle!(ctx, frame);
  expect(lead.hp).toBe(100);
  expect(crossing.hp).toBe(88);
});

test('G14 covers only the triggering hit, at most twice per wave', () => {
  const { game, ctx, tool, frame, lot, strike } = fixture('G14', 3);
  function settle(tick: number) {
    game.combatTick = tick;
    tool.settle!(ctx, frame);
  }
  strike(2);
  strike(15);
  settle(119);
  expect(lot.hp).toBe(133);
  settle(120);
  expect(lot.hp).toBe(135);
  settle(1020);
  strike(12);
  settle(1140);
  expect(lot.hp).toBe(131);
  settle(2040);
  strike(10);
  settle(2160);
  expect(lot.hp).toBe(121);
  tool.endWave!(ctx);
  strike(10);
  settle(2280);
  expect(lot.hp).toBe(119);
});

test('G14 requires uninterrupted proximity and cannot restore a lost property', () => {
  const { game, ctx, tool, frame, lot, strike, move } = fixture('G14');
  strike(10);
  move(1.5);
  move(0.5);
  game.combatTick = 120;
  tool.settle!(ctx, frame);
  expect(lot.hp).toBe(140);
  game.combatTick = 1100;
  strike(10);
  strike(130);
  game.combatTick += 120;
  tool.settle!(ctx, frame);
  expect(lot.hp).toBe(0);
});
