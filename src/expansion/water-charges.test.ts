import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import { readPair } from '../nozzle-pair';
import { scriptedInput } from '../polygon/controllers';
import { fixture } from '../polygon/fixtures';
import { TrialSession } from '../polygon/session';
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

test.each(['release', 'swap', 'range', 'flanked'])('Crosscut: one hit per side at %s', (mode) => {
  const { bot, ticks, game, frame } = lane('W04');
  const depth = mode === 'range' ? 10.5 : 4;
  const far = bot(depth, 2);
  const near = bot(depth, 1);
  const opposite = mode === 'flanked' ? bot(depth, -2) : undefined;
  ticks(1);
  frame.aim = { x: 0, z: -1 };
  ticks(depth * 4 - 1);
  if (mode === 'release' || mode === 'swap') {
    expect(near.hp).toBe(100);
    ticks(1, mode === 'swap', mode !== 'swap');
  }
  if (opposite) expect(opposite.hp).toBe(100);
  ticks(10, false, false);
  expect([near.hp, far.hp]).toEqual([73, 100]);
  if (opposite) expect(opposite.hp).toBe(73);
  expect(game.liters).toBe(8);
});

test('Crosscut spends the capsule on the first hull, never opening behind it', () => {
  const { bot, ticks } = lane('W04');
  const lead = bot(3),
    side = bot(2.5, 1);
  ticks(18);
  ticks(1, false);
  expect([lead.hp, side.hp]).toEqual([73, 100]);
});

test('Crosscut clips each jet independently and a frontal wall prevents both', () => {
  for (const frontal of [false, true]) {
    const { game, bot, ticks } = lane('W04');
    const left = bot(4, -2),
      right = bot(4, 2);
    game.map.tiles[frontal ? cellAt(2.5, 0.5) : cellAt(4.5, 1.5)].solid = true;
    ticks(16);
    ticks(11, false);
    expect([left.hp, right.hp]).toEqual([frontal ? 100 : 73, 100]);
  }
});

test('a late screen blocks only the Crosscut jet still traveling toward it', () => {
  const { game, bot, ticks } = lane('W04');
  ticks(16);
  ticks(2, false);
  const left = bot(4, -2);
  const right = bot(4, 2);
  const screen = { minX: 4, maxX: 5, minZ: 1.5, maxZ: 1.6 };
  game.covers.push({ id: 1, kind: 'screen', previous: screen, current: screen });
  ticks(10, false);
  expect([left.hp, right.hp]).toEqual([73, 100]);
  expect(left.vz).toBeLessThan(0);
});

test('Return Main grazes the front once and spends its return immediately at six, even after swap', () => {
  const { bot, ticks, game } = lane('W05');
  const rear = bot(6),
    front = bot(3),
    third = bot(7);
  ticks(1);
  ticks(7, true, false);
  expect([front.hp, rear.hp]).toEqual([90, 100]);
  ticks(1, true, false);
  expect(rear.hp).toBe(72);
  ticks(30, true, false);
  expect([front.hp, rear.hp, third.hp]).toEqual([90, 72, 100]);
  expect(game.liters).toBe(10);
});

test('Return Main locks the open return at turnaround, not launch or impact', () => {
  const { bot, ticks, game } = lane('W05');
  const front = bot(3),
    lateral = bot(5, 2);
  ticks(14);
  game.player.z += 4;
  ticks(1);
  game.player.z -= 4;
  ticks(20);
  expect([front.hp, lateral.hp]).toEqual([90, 72]);
});

test.each(['out', 'back', 'open'])('Return Main obstruction: %s', (leg) => {
  const { bot, ticks, game } = lane('W05');
  const front = bot(3);
  const wall = game.map.tiles[cellAt(5.5, 0.5)];
  wall.solid = leg === 'out';
  ticks(15);
  wall.solid = leg === 'back';
  ticks(20);
  expect(front.hp).toBe(leg === 'open' ? 62 : 90);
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
  expect([escort.hp, occluded.hp, distant.hp]).toEqual([76, 100, 100]);
  expect(game.events.filter((e) => e.kind === 'burst')).toHaveLength(1);
});

test('Cistern follows the host for 60 ticks from contact, not launch, and a miss leaves no charge', () => {
  const { bot, ticks, game } = lane('W06');
  const host = bot(3),
    old = bot(3, 1),
    next = bot(11, 1);
  ticks(4);
  host.x += 8;
  ticks(59);
  expect(host.hp).toBe(86);
  ticks(1);
  expect([host.hp, old.hp, next.hp]).toEqual([62, 100, 100]);
  ticks(2);
  expect([host.hp, old.hp, next.hp]).toEqual([62, 100, 76]);
  ticks(16);
  ticks(1, false);
  expect(game.liters).toBe(20);
  expect(host.hp).toBe(62);
});

test('Cistern soaks three on swap; Conductor discharges on host and escorts, not the distant hull', () => {
  const { bot, ticks, game, frame } = lane('W06');
  const pack = [bot(3), bot(3, 1), bot(3, -1), bot(4.4)];
  ticks(6);
  ticks(1, true, false);
  expect(pack.map((u) => u.hp)).toEqual([62, 100, 100, 100]);
  ticks(2, false, false);
  expect(pack.map((u) => u.hp)).toEqual([62, 76, 76, 100]);
  const escortHp = pack[1].hp + pack[2].hp;
  for (let i = 0; i < 8; i++) game.stepPractice(STEP, frame.input);
  expect(game.events.filter((e) => e.kind === 'arc')).toHaveLength(3);
  const remaining = pack[1].hp + pack[2].hp;
  expect(remaining).toBeLessThan(escortHp);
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

for (const id of ['W04', 'W05', 'W06'] as const) {
  test(`${id} applies force once across all stages of a shot`, () => {
    const { game, bot, ticks } = lane(id);
    game.levels.force = 1;
    const target = bot(4);
    const { tuning } = entries[id];
    ticks(tuning.interval.shipped);
    let damage = tuning.damage.shipped;
    if ('graze' in tuning) damage += tuning.graze.shipped;
    if ('burst' in tuning) damage += tuning.burst.shipped;
    expect(100 - target.hp).toBeCloseTo(damage * 1.19);
  });

  test(`${id} sustains paid hits on a lone Clerk through held Game.step input`, () => {
    const session = new TrialSession({ ...fixture('F1'), pair: readPair(null, id) });
    const { game } = session;
    const target = game.enemies[0];
    const hp = target.hp;
    for (let i = 0; i < 1080; i++) session.advance(scriptedInput(session));
    const damage = hp - target.hp;
    expect(damage / 18).toBeGreaterThanOrEqual(24);
    expect(damage / 18).toBeLessThanOrEqual(38);
    expect(damage / game.liters).toBeGreaterThanOrEqual(3);
    expect(damage / game.liters).toBeLessThanOrEqual(5);
  });

  test(`${id} breaks an exposed Receiver coupling in one opening`, () => {
    const spec = fixture('F7', { variant: 'receiver-2-exposed' });
    const session = new TrialSession({ ...spec, pair: readPair(null, id) });
    const receiver = session.game.receiver!;
    const held = scriptedInput(session);
    for (let i = 0; i < 210; i++) session.advance(held);
    expect(receiver.breakOrder).toEqual([2]);
  });
}
