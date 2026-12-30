import { expect, test } from 'bun:test';
import { Game } from '../game';
import type { Frame } from './behavior';
import { EXCHANGE } from './exchange';
import { buildDistrict } from './layout';
import { LOCKWORKS } from './lockworks';
import { Spillway, SPILLWAY } from './spillway';
import { entries } from './support-routes';

function scene(kind: keyof typeof entries) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  const layout = kind === 'S03' ? SPILLWAY : kind === 'S02' ? EXCHANGE : LOCKWORKS;
  game.map = buildDistrict(layout);
  game.scenery.restore([]);
  game.phase = 'combat';
  game.wave = kind === 'S03' ? 18 : kind === 'S02' ? 15 : 12;
  if (kind === 'S03') game.machinery = new Spillway();
  Object.assign(game.player, layout.start);
  const ctx = game.combat;
  const actor = game.spawnFixture({
    id: 'lead',
    kind,
    variant: 'normal',
    position: { x: 8.5, z: kind === 'S03' ? 5.5 : kind === 'S02' ? 4.5 : 3.5 },
    tick: 0,
    facing: 0,
    count: 1,
    spacing: 0,
    controller: 'ai',
  });
  const behavior = entries[kind].behavior.create();
  const aim = { x: -1, z: 0 };
  const frame: Frame = {
    actor,
    aim,
    rank: 1,
    held: false,
    paid: false,
    selected: false,
    input: { x: 0, z: 0, aim, spray: false, burst: false, pulse: false },
  };
  function light(x = 8.5, z = 4.5, variant: 'escort' | 'normal' = 'escort') {
    return game.spawnFixture({
      id: `escort-${x}-${z}`,
      kind: 'clerk',
      variant,
      position: { x, z },
      tick: 0,
      facing: 0,
      count: 1,
      spacing: 0,
      controller: 'ai',
    });
  }
  function at(tick: number) {
    game.combatTick = tick;
    behavior.intent!(ctx, frame);
  }
  return { game, actor, behavior, light, ctx, at };
}

test('S01: a rinsed rib stays clear, the adjacent prisoner waits for the original deadline', () => {
  const { light, ctx, at } = scene('S01');
  const a = light(),
    b = light(9.5),
    c = light(7.5);
  at(0);
  at(59);
  expect(ctx.devices).toHaveLength(0);
  at(60);
  expect(ctx.devices).toHaveLength(3);
  a.x = 5.5;
  at(68);
  expect(ctx.status(a).heldUntil).toBe(116);
  const rib = ctx.devices.find((d) => d.z === a.z)!;
  rib.hp = 0;
  b.x = 5.5;
  b.z = 3.5;
  c.x = 5.5;
  at(80);
  expect(ctx.status(a).heldUntil).toBe(80);
  expect(ctx.status(b).heldUntil).toBe(116);
  expect(ctx.status(c).heldUntil).toBeUndefined();
  at(300);
  expect(ctx.devices.every((d) => !d.remaining)).toBe(true);
});

test('S01: joint release has one clock and losing the Tender frees both lights early', () => {
  const { actor, behavior, ctx, light, at } = scene('S01');
  const a = light(),
    b = light(9.5);
  at(0);
  a.x = 5.5;
  at(60);
  b.x = 5.5;
  b.z = 5.5;
  at(72);
  expect(ctx.status(a).heldUntil).toBe(108);
  expect(ctx.status(b).heldUntil).toBe(108);
  behavior.wreck!(ctx, actor, 'needle');
  expect(ctx.status(a).heldUntil).toBe(72);
  expect(ctx.status(b).heldUntil).toBe(72);
});

test('S02: painted bypass preserves property, speed and position; knocking the Clerk off ends it', () => {
  const { ctx, light, at, actor, game } = scene('S02');
  const clerk = light(9.5, 3.5);
  const status = ctx.status(clerk);
  status.property = 2;
  at(0);
  at(71);
  expect(status.route).toBeUndefined();
  expect(game.intents.some((m) => m.target === clerk.id && m.end.z === -4.5)).toBe(true);
  at(72);
  expect(clerk).toMatchObject({ x: 9.5, z: 3.5 });
  expect(status.route).toEqual({ x: 11.5, z: 4.5 });
  expect(status.property).toBe(2);
  expect(status.speed).toBeUndefined();
  expect(status.routeUntil).toBe(252);
  clerk.z += 3;
  at(73);
  expect(status.route).toBeUndefined();
  expect(ctx.status(actor).exit).toBe(true);
});

test('S02: spraying the Marshal on the dispatch tick beats the signal', () => {
  const { game, actor, ctx, light, at, behavior } = scene('S02');
  const clerk = light(9.5, 3.5);
  at(0);
  game.combatTick = 72;
  behavior.impact!(ctx, {
    target: actor,
    from: game.player,
    source: 'needle',
    direct: true,
    secondary: false,
    damage: 1,
    push: 1,
    paidSlot: 0,
  });
  at(72);
  expect(ctx.status(clerk).received).toBeFalsy();
  expect(ctx.status(actor).exit).toBe(true);
});

test('S02: a committed Clerk keeps its strike, not a new order', () => {
  const { ctx, light, at } = scene('S02');
  const clerk = light(9.5, 3.5);
  at(0);
  clerk.windup = 0.25;
  at(72);
  expect(clerk.windup).toBe(0.25);
  expect(ctx.status(clerk).route).toBeUndefined();
});

test('S03: a pad occupied on dispatch wins and retains its first charge tick', () => {
  const { game, ctx, at, actor } = scene('S03');
  const bank = game.valves!;
  at(0);
  at(89);
  bank.occupy(bank.pads[2]);
  at(90);
  expect(bank.pads[2]).toMatchObject({ charge: 1, diverted: 0 });
  expect(ctx.status(actor).exit).toBe(true);
});

test('S03: a locked pad survives; spray the drum to restore a different diverted pad', () => {
  const { game, ctx, at } = scene('S03');
  const bank = game.valves!;
  bank.lock({ x: 0.5, z: 0.5 }, bank.pads[2]);
  at(0);
  at(90);
  expect(bank.candidate).toBe(3);
  expect(bank.pads[2].diverted).toBe(0);
  expect(bank.pads.filter((p) => p.diverted === 120)).toHaveLength(1);
  ctx.devices[0].hp = 0;
  at(91);
  expect(bank.pads.every((p) => !p.diverted)).toBe(true);
  expect(bank.candidate).toBe(3);
});

test('S03: no all-pad lockout if the last alternative disappears', () => {
  const { game, ctx, at, actor } = scene('S03');
  const bank = game.valves!;
  at(0);
  at(90);
  expect(bank.pads[2].diverted).toBe(120);
  bank.pads[0].broken = bank.pads[1].broken = true;
  at(91);
  expect(bank.pads[2].diverted).toBe(0);
  expect(ctx.status(actor).exit).toBe(true);
});

test('S04: repair caps at six and does not roll back or repeat on death', () => {
  const { light, ctx, actor, at, behavior } = scene('S04');
  const clerk = light();
  clerk.capacity = 30;
  clerk.hp = 12;
  at(0);
  at(71);
  expect(clerk.hp).toBe(12);
  at(72);
  at(144);
  behavior.wreck!(ctx, actor, 'pulse');
  expect(clerk.hp).toBe(18);
  expect(ctx.status(clerk).received).toBe(true);
});

for (const reason of ['separation', 'death', 'prior receipt', 'non-escort'] as const) {
  test(`S04: no repair after ${reason}`, () => {
    const { light, ctx, at } = scene('S04');
    const unit = light(8.5, 4.5, reason === 'non-escort' ? 'normal' : 'escort');
    unit.hp = 1;
    if (reason === 'prior receipt') ctx.status(unit).received = true;
    at(0);
    if (reason === 'separation') unit.x -= 4;
    if (reason === 'death') unit.hp = 0;
    at(72);
    expect(unit.hp).toBe(reason === 'death' ? 0 : 1);
  });
}

test('S05: brace and movement lock expire together; the clamped escort still takes damage', () => {
  const { light, ctx, at, actor } = scene('S05');
  const unit = light();
  at(0);
  at(60);
  expect(ctx.status(unit)).toMatchObject({ heldUntil: 180, braceUntil: 180, received: true });
  const hp = unit.hp;
  const control = light(9.5);
  ctx.hit(unit, 1, 'W01', 2, { x: unit.x - 1, z: unit.z }, true);
  ctx.hit(control, 1, 'W01', 2, { x: control.x - 1, z: control.z }, true);
  expect(control.vx).toBeGreaterThan(0);
  expect(unit.vx).toBeCloseTo(control.vx / 2);
  expect(unit.hp).toBeLessThan(hp);
  at(180);
  expect(ctx.status(actor).exit).toBe(true);
  expect(ctx.status(unit).heldUntil).toBeLessThanOrEqual(180);
});
