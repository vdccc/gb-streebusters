import { expect, test } from 'bun:test';
import { conductingCells } from '../conduction';
import { Game } from '../game';
import { cellAt } from '../grid';
import type { Frame } from './behavior';
import { clipSegment } from './contacts';
import { EXCHANGE } from './exchange';
import { buildDistrict } from './layout';
import { entries } from './support-cover';

function yard(kind: keyof typeof entries, x = -6.5, z = 4.5) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.map = buildDistrict(EXCHANGE);
  game.scenery.restore([]);
  Object.assign(game.player, { x: 6.5, z });
  const ctx = game.combat;
  function spawn(kind: keyof typeof entries | 'clerk', x: number, z: number) {
    return game.spawnFixture({
      id: `${kind}:${x}:${z}`,
      kind,
      position: { x, z },
      variant: kind === 'clerk' ? 'escort' : 'normal',
      facing: 0,
      tick: 0,
      count: 1,
      spacing: 0,
      controller: 'passive',
    });
  }
  const actor = spawn(kind, x, z);
  const frame: Frame = {
    actor,
    input: { x: 0, z: 0, aim: actor, spray: false, burst: false, pulse: false },
    aim: { x: 1, z: 0 },
    held: false,
    selected: false,
    paid: false,
    rank: 1,
  };
  const handler = entries[kind].behavior.create();
  function through(tick: number) {
    for (; game.combatTick <= tick; game.combatTick++) handler.intent!(ctx, frame);
  }
  return { game, actor, ctx, handler, through, clerk: (x: number, z = 4.5) => spawn('clerk', x, z) };
}

test('Pace Cart grants two walking boosts; leaving ends only that boost and spends the receipt', () => {
  const { clerk, actor, ctx, through, handler } = yard('S06');
  const left = clerk(-7.5),
    right = clerk(-5.5),
    third = clerk(-4.5);
  through(59);
  expect(ctx.status(left).received).toBeFalsy();
  through(60);
  for (const unit of [left, right])
    expect(ctx.status(unit)).toMatchObject({ received: true, speed: 1.15, speedUntil: 180 });
  expect(ctx.status(third).received).toBeFalsy();
  left.x -= 2;
  through(61);
  expect(ctx.status(left).speedUntil).toBe(61);
  left.x += 2;
  through(90);
  expect(ctx.status(left).speedUntil).toBe(61);
  expect(ctx.status(right).speedUntil).toBe(180);
  handler.wreck!(ctx, actor, 'needle');
  expect(ctx.status(right).speedUntil).toBe(91);
  expect(ctx.status(right).received).toBe(true);
});

test('a previous benefit or a committed swing prevents the drum grant', () => {
  const { clerk, ctx, through } = yard('S06');
  const used = clerk(-7.5),
    busy = clerk(-5.5);
  ctx.status(used).received = true;
  busy.windup = 0.25;
  through(60);
  expect(ctx.status(used).speedUntil).toBeUndefined();
  expect(ctx.status(busy).received).toBeFalsy();
  expect(busy.windup).toBe(0.25);
});

test('Wick Wagon breaks a live Switchbox path once; a fresh wash reconnects it', () => {
  const { game, through } = yard('S07');
  const source = cellAt(-5.5, 4.5);
  const road = game.map.tiles.slice(source, source + 4);
  game.deployables.push({ x: -5.5, z: 4.5, kind: 'cabinet', hp: 24, capacity: 24 });
  const connected = () =>
    conductingCells(
      game.map,
      source,
      game.blocked,
      new Int16Array(25),
      new Int8Array(25),
      new Uint8Array(25),
    );
  for (const tile of road) tile.wet = 1;
  through(59);
  expect(connected()).toBe(4);
  through(60);
  expect(road.map((tile) => tile.wet)).toEqual([1, 0, 0, 1]);
  expect(connected()).toBe(1);
  for (const tile of road) tile.wet = 1;
  through(150);
  expect(connected()).toBe(4);
});

test('Wick Wagon does not dry disconnected roads or a destroyed circuit', () => {
  const { game, through } = yard('S07');
  const source = cellAt(-5.5, 4.5);
  const road = game.map.tiles.slice(source, source + 3);
  for (const tile of road) tile.wet = 1;
  through(60);
  expect(game.intents).toHaveLength(0);
  game.deployables.push({ x: -5.5, z: 4.5, kind: 'cabinet', hp: 24, capacity: 24 });
  through(100);
  game.deployables[0].hp = 0;
  through(130);
  expect(road.map((tile) => tile.wet)).toEqual([1, 1, 1]);
});

test('Tarpaulin clips both directions for 120 ticks and leaves the street walkable', () => {
  const { game, actor, ctx, through } = yard('S08');
  const end = { x: -4.5, z: actor.z };
  through(59);
  expect(ctx.visible(actor, end)).toBe(true);
  through(60);
  expect(ctx.clip(actor, end)).toBeCloseTo(0.95);
  expect(clipSegment(end, actor, 0.1, game.covers)?.point.x).toBeCloseTo(-5.35);
  const walker = { x: actor.x, z: actor.z };
  for (let i = 0; i < 8; i++) ctx.move(walker, 0.25, 0, 0.25);
  expect(walker).toEqual(end);
  through(179);
  expect(ctx.visible(end, actor)).toBe(false);
  through(180);
  expect(ctx.visible(end, actor)).toBe(true);
});

test('folding the curtain on death preserves the car', () => {
  const { game, actor, ctx, through, handler } = yard('S08');
  const bounds = { minX: -2, maxX: 2, minZ: -1, maxZ: 1 };
  const yardCar = { id: 9, kind: 'car' as const, previous: bounds, current: bounds };
  game.covers.push(yardCar);
  through(60);
  expect(game.covers).toHaveLength(2);
  handler.wreck!(ctx, actor, 'needle');
  expect(game.covers).toEqual([yardCar]);
});

test('Return Winch reels a wounded light two tiles, without healing or shielding it', () => {
  const { clerk, ctx, through } = yard('S09');
  const healthy = clerk(-7.5),
    wound = clerk(-2.5);
  wound.hp = 10;
  through(59);
  expect(wound.x).toBe(-2.5);
  through(65);
  expect(wound.x).toBeCloseTo(-3.5);
  expect(ctx.status(wound).shieldUntil).toBeUndefined();
  through(72);
  expect(wound.x).toBeCloseTo(-4.5);
  expect(wound.hp).toBe(10);
  expect(ctx.status(healthy).received).toBeFalsy();
});

test('a freight car crossing the cable on the dispatch tick cancels the pull', () => {
  const { game, clerk, ctx, through } = yard('S09', -5.5, -3.5);
  const wound = clerk(-5.5);
  wound.hp = 10;
  through(59);
  expect(game.intents[0].target).toBe(wound.id);
  const bounds = { minX: -7, maxX: -3, minZ: -1, maxZ: 1 };
  game.covers.push({ id: 9, kind: 'car', previous: bounds, current: bounds });
  through(72);
  expect(wound.z).toBe(4.5);
  expect(ctx.status(wound).received).toBeFalsy();
});

function booth() {
  const run = yard('S10', -7.5, 3.5);
  const { game, clerk } = run;
  game.navigation.clear();
  game.navigation.seed(cellAt(4.5, 4.5));
  game.navigation.fill(game.blocked);
  return { ...run, passenger: clerk(-8.5) };
}

test.each([-1, 0, 1])('Toll Booth checks both arches before skipping (broken arch %i)', (broken) => {
  const { through, ctx, passenger } = booth();
  through(89);
  expect(ctx.devices.map((gate) => gate.x)).toEqual([-5.5, -3.5]);
  passenger.x = -5.5;
  if (broken >= 0) ctx.devices[broken].hp = 0;
  through(90);
  expect(passenger.x).toBe(broken < 0 ? -3.5 : -5.5);
  expect(!!ctx.status(passenger).received).toBe(broken < 0);
  expect(ctx.devices.every((gate) => gate.hp === 0)).toBe(true);
});

test('Toll Booth never deposits a Clerk in attack range, even if the mech arrives late', () => {
  const { through, passenger, game } = booth();
  through(89);
  passenger.x = -5.5;
  Object.assign(game.player, { x: -2.5, z: 4.5 });
  through(90);
  expect(passenger.x).toBe(-5.5);
});

test('no shortcut into property attack range', () => {
  const { through, game, ctx } = booth();
  Object.assign(game.map.objectives[0], { x: -3.5, z: 7.5 });
  through(90);
  expect(ctx.devices).toHaveLength(0);
});
