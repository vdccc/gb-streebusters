import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import type { Frame } from './behavior';
import { entries } from './water-charges';

function lane(id: keyof typeof entries) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(game.player, { x: 0.5, z: 0.5, nozzle: 'conductor' });
  const effect = entries[id].behavior.create();
  const frame: Frame = {
    aim: { x: 1, z: 0 },
    selected: true,
    held: true,
    paid: false,
    rank: 1,
    input: {
      x: 0,
      z: 0,
      aim: { x: 12, z: 0.5 },
      spray: true,
      pulse: false,
      burst: false,
      refill: false,
    },
  };
  function ticks(n: number, held = true, selected = true) {
    frame.selected = selected;
    frame.held = held;
    for (let i = 0; i < n; i++) {
      frame.paid = false;
      effect.fire!(game.combat, frame);
      game.combatTick++;
    }
  }
  function bot(depth: number, side = 0) {
    return game.spawnFixture({
      id: `clerk-${game.enemies.length}`,
      kind: 'clerk',
      hp: 100,
      position: { x: 0.5 + depth, z: 0.5 + side },
      variant: 'normal',
      controller: 'fixed',
      facing: 0,
      count: 1,
      tick: 0,
      spacing: 0,
    });
  }
  return { game, frame, ticks, bot, effect };
}

test.each(['release', 'swap', 'range'])('Crosscut: one hit on either side at %s', (mode) => {
  const { bot, ticks, game, frame } = lane('W04');
  const depth = mode === 'range' ? 7 : 4;
  const far = bot(depth, 2);
  const near = bot(depth, 1);
  const opposite = bot(depth, -2);
  ticks(1);
  frame.aim = { x: 0, z: -1 };
  ticks(depth * 6 - 1);
  if (mode !== 'range') ticks(1, mode === 'swap', mode !== 'swap');
  expect([near.hp, far.hp, opposite.hp]).toEqual([82, 100, 82]);
  expect(game.liters).toBe(11);
});

test('Crosscut spends the capsule on the first hull, never opening behind it', () => {
  const { bot, ticks } = lane('W04');
  const lead = bot(3),
    side = bot(2.5, 1);
  ticks(18);
  ticks(1, false);
  expect([lead.hp, side.hp]).toEqual([82, 100]);
});

test('Crosscut clips each jet independently and a frontal wall prevents both', () => {
  for (const frontal of [false, true]) {
    const { game, bot, ticks } = lane('W04');
    const left = bot(4, -2),
      right = bot(4, 2);
    game.map.tiles[frontal ? cellAt(2.5, 0.5) : cellAt(4.5, 1.5)].solid = true;
    ticks(24);
    ticks(1, false);
    expect([left.hp, right.hp]).toEqual([frontal ? 100 : 82, 100]);
  }
});

test('Return Main grazes the front once and spends its return immediately at six, even after swap', () => {
  const { bot, ticks, game } = lane('W05');
  const rear = bot(6),
    front = bot(3),
    third = bot(7);
  ticks(1);
  ticks(6, true, false);
  expect([front.hp, rear.hp]).toEqual([94, 100]);
  ticks(1, true, false);
  expect(rear.hp).toBe(82);
  ticks(30, true, false);
  expect([front.hp, rear.hp, third.hp]).toEqual([94, 82, 100]);
  expect(game.liters).toBe(12);
});

test('Return Main locks the open return at turnaround, not launch or impact', () => {
  const { bot, ticks, game } = lane('W05');
  const front = bot(3),
    lateral = bot(4, 2);
  ticks(10);
  game.player.z += 4;
  ticks(1);
  game.player.z -= 4;
  ticks(20);
  expect([front.hp, lateral.hp]).toEqual([94, 82]);
});

test.each(['out', 'back', 'open'])('Return Main obstruction: %s', (leg) => {
  const { bot, ticks, game } = lane('W05');
  const front = bot(3);
  const wall = game.map.tiles[cellAt(5.5, 0.5)];
  wall.solid = leg === 'out';
  ticks(11);
  wall.solid = leg === 'back';
  ticks(20);
  expect(front.hp).toBe(leg === 'open' ? 76 : 94);
});

test('A moving car cuts a flying hoop even when it clears the lane by tick end', () => {
  const { bot, ticks, game } = lane('W05');
  const lead = bot(3);
  game.covers.push({
    id: 1,
    kind: 'car',
    previous: { minX: 0.8, maxX: 1, minZ: -1, maxZ: 0 },
    current: { minX: 0.8, maxX: 1, minZ: 1, maxZ: 2 },
  });
  ticks(1);
  game.covers.length = 0;
  ticks(30);
  expect(lead.hp).toBe(100);
});

test('Cistern ruptures once when release and host death coincide, ignoring cover and range casualties', () => {
  const { bot, ticks, game, effect } = lane('W06');
  const host = bot(3),
    escort = bot(3, -1),
    occluded = bot(3, 1),
    distant = bot(5);
  const bounds = { minX: 3, maxX: 4, minZ: 0.9, maxZ: 1.1 };
  game.covers.push({ id: 2, kind: 'screen', previous: bounds, current: bounds });
  ticks(5);
  game.combat.hit(host, 100, 'W04');
  effect.wreck!(game.combat, host, 'W04');
  ticks(65, false);
  expect([escort.hp, occluded.hp, distant.hp]).toEqual([94, 100, 100]);
  expect(game.events.filter((e) => e.kind === 'burst')).toHaveLength(1);
});

test('Cistern follows the host for 60 ticks from contact, not launch, and a miss leaves no charge', () => {
  const { bot, ticks, game } = lane('W06');
  const host = bot(3),
    old = bot(3, 1),
    next = bot(6, 1);
  ticks(4);
  host.x += 3;
  ticks(59);
  expect(host.hp).toBe(100);
  ticks(1);
  expect([host.hp, old.hp, next.hp]).toEqual([94, 100, 94]);
  ticks(16);
  ticks(1, false);
  expect(game.liters).toBe(26);
  expect(host.hp).toBe(94);
});

test('Cistern soaks three on swap; a real Conductor shot links to the soaked escorts only', () => {
  const { bot, ticks, game, frame } = lane('W06');
  const pack = [bot(3), bot(3, 1), bot(3, -1), bot(4.4)];
  ticks(6);
  ticks(1, true, false);
  expect(pack.map((u) => u.hp)).toEqual([94, 94, 94, 100]);
  for (let i = 0; i < 8; i++) game.stepPractice(STEP, frame.input);
  expect(game.events.filter((e) => e.kind === 'arc')).toHaveLength(2);
  expect(pack[1].hp + pack[2].hp).toBeLessThan(188);
  expect(pack[3].hp).toBe(100);
});

test.each(['W04', 'W05', 'W06'] as const)(
  '%s denies dry launches; recycle and cooldown apply once across swaps',
  (id) => {
    const { game, ticks, frame } = lane(id);
    const { cost, interval } = entries[id].tuning;
    game.levels.recycle = 1;
    const price = cost.shipped * 0.88;
    game.player.water = price - 0.01;
    ticks(1);
    expect(frame.paid).toBe(false);
    expect(game.effects).toHaveLength(0);
    game.player.water = 100;
    ticks(1);
    expect(frame.paid).toBe(true);
    ticks(1, true, false);
    ticks(interval.shipped - 2);
    expect(game.liters).toBeCloseTo(price);
    ticks(1);
    expect(game.liters).toBeCloseTo(2 * price);
  },
);
