import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { MAX_ENEMIES } from './content';
import { SCRAP_LIMIT } from './enemy-scrap';
import { cellAt, distance } from './world';

const idle = {
  x: 0,
  z: 0,
  aim: { x: 0.5, z: 1.5 },
  spray: false,
  refill: false,
  burst: false,
  pulse: false,
};

for (const [short, call, old] of [
  [false, false, 35],
  [true, false, 10],
  [false, true, 11],
  [true, true, 8],
] as const) {
  test(`opening live dispatch is four times old roster: short=${short} calls=${call}`, () => {
    const game = new Game(short, 19, call),
      fight = new Fight(game);
    fight.begin(35);
    const seen = new Set<number>();
    for (let i = 0; i < 35 / STEP; i++) {
      fight.step(STEP, idle);
      for (const unit of fight.enemies) {
        seen.add(unit.id);
        unit.hp = 0;
      }
    }
    expect(seen.size).toBe(old * 4);
  });
}

test('late wave places over three legacy caps of live machines, stays bounded and finite', () => {
  const game = new Game(false, 23, false),
    fight = new Fight(game);
  game.wave = 11;
  fight.begin(42, 'market');
  let peak = 0;
  for (let n = 0; n < 45 / STEP; n++) {
    fight.step(STEP, idle);
    peak = Math.max(peak, fight.enemies.length);
    // Keep this a crowd stress test rather than a last-objective race.
    for (const o of game.map.objectives) o.hp = o.capacity;
    game.player.hp = 100;
  }
  expect(peak).toBeGreaterThanOrEqual(144);
  expect(peak).toBeLessThanOrEqual(MAX_ENEMIES);
  expect(fight.enemies.filter((e) => e.kind === 'market').length).toBeLessThanOrEqual(1);
  expect(fight.enemies.every((e) => Number.isFinite(e.x + e.z))).toBe(true);
});

test('killed machines become pooled, locally pushable scrap that expires instead of accumulating', () => {
  const game = new Game(false, 42),
    fight = new Fight(game);
  fight.begin(10);
  while (!fight.enemies.length) fight.step(STEP, idle);
  const first = fight.enemies[0];
  first.hp = 0;
  fight.step(STEP, idle);
  expect(game.scrap.parts.length).toBeGreaterThanOrEqual(4);
  for (const p of game.scrap.parts) expect(distance(p, first)).toBeLessThan(1);
  const p = game.scrap.parts[0],
    vx = p.vx;
  game.scrap.jet({ x: p.x - 3, z: p.z }, 1, 0, 2, 0.2, 1);
  expect(p.vx).toBe(vx);
  game.scrap.jet({ x: p.x - 1, z: p.z }, 1, 0, 2, 0.2, 1);
  expect(p.vx).toBeGreaterThan(vx);
  for (let j = 0; j < 100; j++) game.scrap.shatter(first);
  expect(game.scrap.parts).toHaveLength(SCRAP_LIMIT);
  for (let j = 0; j < 4 / STEP; j++) game.scrap.step(STEP);
  expect(game.scrap.parts).toHaveLength(0);
});

test('actual trident drives loose parts along its exposed fork but not behind the central wall', () => {
  const game = new Game(false, 17, false);
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  Object.assign(game.player, { x: 0.5, z: 0.5, nozzle: 'triple' });
  game.map.tiles[cellAt(3.5, 0.5)].solid = true;
  game.scrap.shatter({
    id: 33,
    kind: 'clerk',
    x: 4,
    z: 0.5,
    livery: 14,
    hp: 0,
    capacity: 26,
    wet: 1,
    windup: 0,
    facing: 0,
  });
  const [protectedPart, exposedPart] = game.scrap.parts;
  const place = (p: typeof exposedPart, z: number) =>
    Object.assign(p, { x: 5.2, z, y: 0.08, vx: 0, vz: 0, vy: 0 });
  place(protectedPart, 0.5);
  place(exposedPart, 0.5 + 4.7 * Math.tan(0.31));
  for (let t = 0; t < 32; t++) game.stepPractice(STEP, { ...idle, aim: { x: 12, z: 0.5 }, spray: true });
  expect(protectedPart.x).toBe(5.2);
  expect(exposedPart.x).toBeGreaterThan(5.8);
  expect(exposedPart.z).toBeGreaterThan(0.5 + 4.7 * Math.tan(0.31));
});
