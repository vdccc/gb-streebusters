import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { UNITS } from './content';
import { cellAt, NO_CELL } from './world';

const idle = { x: 0, z: 0, aim: { x: 0.5, z: 0.5 }, spray: false, burst: false, pulse: false };

test.each([true, false])('the first ship keeps a broad front inland (short=%j)', (short) => {
  const game = new Game(short, 19, false);
  game.skip();
  for (let i = 0; i < 5 / STEP && game.enemies.length < 6; i++) game.step(STEP, idle);
  const row = game.enemies.slice(3, 6);
  expect(row).toHaveLength(3);
  expect(row.every((u) => u.landed)).toBe(true);
  const start = row[0].z;
  // Measure the first five tiles inland from the row's actual ramp, before
  // the longer approach reaches the mill yard and splits around scenery.
  for (let i = 0; i < 3 / STEP && row[0].z > start - 5; i++) game.step(STEP, idle);
  expect(row.every((u) => u.z < start - 4)).toBe(true);
  expect(new Set(row.map((u) => Math.floor(u.x))).size).toBe(3);
  expect(Math.max(...row.map((u) => u.x)) - Math.min(...row.map((u) => u.x))).toBeGreaterThan(2.4);
});

function line(kind: 'clerk' | 'sludge', choke = false) {
  const game = new Game(false, 19, false);
  const fight = new Fight(game);
  Object.assign(game.player, idle.aim);
  game.scenery.impact(idle.aim, 64, 250);
  for (const tile of game.map.tiles) tile.solid = choke && tile.x >= 5 && tile.x < 7 && tile.z !== 0.5;
  for (let i = 0; i < 5; i++) {
    fight.enemies.push({
      id: i + 1,
      kind,
      x: 6.5 + i * 0.7,
      z: 0.5,
      hp: UNITS[kind].hp,
      capacity: UNITS[kind].hp,
      livery: 0,
      wet: 0,
      windup: 0,
      facing: 0,
      vx: 0,
      vz: 0,
      cooldown: 0,
      waypoint: NO_CELL,
      windupDamage: 0,
      spawnClock: 5,
      offspring: 0,
      replica: false,
      escort: kind === 'sludge',
      pursuingPlayer: false,
      target: null,
    });
  }
  return { game, fight };
}
test.each(['clerk', 'sludge'] as const)(
  'a single file of %s escorts splits to either side, then attacks',
  (kind) => {
    const { game, fight } = line(kind);
    for (let i = 0; i < 3.8 / (UNITS[kind].speed * 1.4) / STEP; i++) fight.step(STEP, idle);
    const offsets = fight.enemies.map((u) => u.z - game.player.z);
    expect(Math.min(...offsets)).toBeLessThan(-1.25);
    expect(Math.max(...offsets)).toBeGreaterThan(1.25);
    expect(offsets.some((offset) => Math.abs(offset) < 0.3)).toBe(true);
    for (let i = 0; i < 5 / STEP; i++) fight.step(STEP, idle);
    expect(fight.enemies.every((u) => u.target?.type === 'player' || u.cooldown > 0)).toBe(true);
    expect(game.player.hp).toBeLessThan(100);
  },
);
test('a one-cell gap stays passable and the pack widens again outside it', () => {
  const { game, fight } = line('clerk', true);
  let spread = 0;
  for (let i = 0; i < 5 / STEP; i++) {
    fight.step(STEP, idle);
    for (const u of fight.enemies) {
      if (u.x < 4.5) spread = Math.max(spread, Math.abs(u.z - game.player.z));
      for (const dx of [-0.39, 0.39])
        for (const dz of [-0.39, 0.39]) expect(game.blocked(cellAt(u.x + dx, u.z + dz))).toBe(false);
    }
  }
  expect(spread).toBeGreaterThan(1);
  expect(fight.enemies.every((u) => u.x < 2)).toBe(true);
  expect(game.player.hp).toBeLessThan(100);
});
