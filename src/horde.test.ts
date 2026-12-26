import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { MAX_ENEMIES, UNITS } from './content';
import { BEARINGS, bearingFor, CRAFT_LIMIT } from './landing';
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
    const seconds = call ? (short ? 24 : 46) : short ? 11 : 90;
    fight.begin(seconds);
    const seen = new Set<number>();
    for (let i = 0; i < seconds / STEP; i++) {
      expect(fight.landings.vessels.length).toBeLessThanOrEqual(CRAFT_LIMIT);
      fight.step(STEP, idle);
      for (const unit of fight.enemies) {
        expect(unit.landed).toBe(true);
        seen.add(unit.id);
        unit.hp = 0;
      }
    }
    expect(seen.size).toBe(old * 4);
  });
}

test.each([true, false])(
  'the opening pack reaches engagement range before halfway (short=%s)',
  (short) => {
    const game = new Game(short, 19, false);
    game.skip();
    const halfway = game.timer / 2;
    let engaged = false;
    for (let n = 1; n * STEP < halfway; n++) {
      game.step(STEP, idle);
      if (n === Math.round((short ? 4 : 10) / STEP))
        expect(game.enemies.length).toBeGreaterThanOrEqual(short ? 5 : 4);
      if (game.enemies.some((e) => e.landed && (e.pursuingPlayer || e.windup))) engaged = true;
    }
    expect(engaged).toBe(true);
  },
);
test.each([
  { short: true, call: false, wave: 1 },
  { short: false, call: false, wave: 3 },
  { short: false, call: true, wave: 7 },
])('wave $wave dispatches a compact row, with a quiet interval', ({ short, call, wave }) => {
  const game = new Game(short, 19, call);
  game.wave = wave;
  const fight = new Fight(game);
  fight.begin(short ? 11 : 90);
  for (let i = 0; i < 4 / STEP && !fight.enemies.length; i++) fight.step(STEP, idle);
  expect(fight.enemies).toHaveLength(3);
  const pier = game.map.berths[BEARINGS.indexOf(bearingFor(wave, 0))];
  for (const [i, unit] of fight.enemies.entries()) {
    expect(unit.landed).toBe(true);
    expect(distance(unit, pier.apron)).toBeLessThan(3.3);
    expect(distance(unit, game.player)).toBeGreaterThan(4.2);
    expect(game.blocked(cellAt(unit.x, unit.z))).toBe(false);
    for (const other of fight.enemies.slice(i + 1))
      expect(distance(unit, other)).toBeGreaterThan(UNITS[unit.kind].radius + UNITS[other.kind].radius);
  }
  for (let n = 0; n < Math.floor(0.15 / STEP); n++) fight.step(STEP, idle);
  expect(fight.enemies).toHaveLength(3);
  for (let n = 0; n < Math.floor(0.25 / STEP); n++) fight.step(STEP, idle);
  expect(fight.enemies.length).toBeGreaterThan(3);
});

test('a sealed south pier redirects every pending seat, including one boss, to the northwest ship', () => {
  const game = new Game(true, 19, false);
  const south = game.map.berths[4];
  const northwest = game.map.berths[7];
  for (const tile of game.map.tiles) if (distance(tile, south.apron) <= 1) tile.solid = true;
  const fight = new Fight(game);
  fight.begin(11, 'market');
  const arrivals = new Map<number, string>();
  for (let n = 0; n < 11 / STEP; n++) {
    fight.step(STEP, idle);
    for (const unit of fight.enemies) {
      expect(unit.landed).toBe(true);
      expect(distance(unit, northwest.apron)).toBeLessThan(3.3);
      arrivals.set(unit.id, unit.kind);
      unit.hp = 0;
    }
  }
  expect(arrivals.size).toBe(41);
  expect([...arrivals.values()].filter((k) => k === 'market')).toHaveLength(1);
});

function courierPursuit() {
  const game = new Game(false, 19, false);
  const fight = new Fight(game);
  fight.begin(30);
  while (!fight.enemies.length) fight.step(STEP, idle);
  const courier = fight.enemies.find((unit) => unit.kind === 'courier')!;
  fight.clear();
  const start = { x: -3.5, z: -0.5 };
  Object.assign(courier, start, { travelX: 0, travelZ: 0, waypoint: -1 });
  Object.assign(game.player, { x: 5.5, z: -0.5 });
  fight.enemies.push(courier);
  return { game, fight, courier, start };
}

test('a courier reaches cruise speed, then sprints on a straight unless wet', () => {
  function run(wet: number) {
    const { fight, courier, start } = courierPursuit();
    const samples = [];
    for (let i = 0; i < 1 / STEP; i++) {
      courier.wet = wet;
      const x = courier.x;
      fight.step(STEP, idle);
      samples.push((courier.x - x) / STEP);
    }
    expect(courier.pursuingPlayer).toBe(true);
    return { samples, distance: distance(courier, start) };
  }
  const dry = run(0);
  expect(dry.samples[0]).toBeGreaterThan(0.1);
  expect(dry.samples[0]).toBeLessThan(0.35);
  expect(dry.samples[11]).toBeGreaterThan(2.2);
  expect(dry.samples[19]).toBeCloseTo(4.27, 2);
  expect(dry.samples.at(-1)).toBeCloseTo(4.27 * 1.5, 2);
  expect(dry.distance).toBeGreaterThan(3.55);
  const wet = run(1);
  expect(wet.samples.at(-1)).toBeLessThan(3.52);
  expect(wet.distance).toBeLessThan(dry.distance);
});

test('bots carry velocity around a corner, then brake into a windup without missing their melee reach', () => {
  const { game, fight, courier } = courierPursuit();
  game.map.tiles[cellAt(0.5, -0.5)].solid = true;
  let turned = false;
  let windupAt: { x: number; z: number } | undefined;
  const radius = UNITS.courier.radius;
  for (let i = 0; i < 4 / STEP && game.player.hp === 100; i++) {
    fight.step(STEP, idle);
    for (const [dx, dz] of [
      [-radius, -radius],
      [-radius, radius],
      [radius, -radius],
      [radius, radius],
    ]) {
      expect(game.blocked(cellAt(courier.x + dx, courier.z + dz))).toBe(false);
    }
    if ((courier.travelX ?? 0) > 0.3 && (courier.travelZ ?? 0) < -0.3) turned = true;
    if (courier.windup > 0 && !windupAt) windupAt = { x: courier.x, z: courier.z };
    if (windupAt) expect(distance(courier, windupAt)).toBeLessThan(0.15);
  }
  expect(turned).toBe(true);
  expect(courier.x).toBeGreaterThan(4.5);
  expect(windupAt).toBeDefined();
  expect(game.player.hp).toBeLessThan(100);
});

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
