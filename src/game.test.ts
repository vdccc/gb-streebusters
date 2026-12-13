import { describe, expect, test } from 'bun:test';
import { defenseInput, idle, prepareShortWave, upgradePriority } from '../scripts/qa-drive';
import { BUILD } from './content';
import { Game, STEP } from './game';
import type { Input } from './model';
import { NOZZLES } from './nozzles';
import { cellAt, distance, Flow } from './world';

function tick(game: Game, seconds: number, input: Input = idle) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) game.step(STEP, input);
  game.events.length = 0;
}

function build(game: Game, x: number, z: number) {
  if (game.build !== 'sprinkler') game.select('sprinkler');
  return game.place({ x, z });
}

function runWave(game: Game) {
  game.skip();
  // Field-kit draft frames don't advance the wave clock. Leave headroom for actual choices.
  const budget = Math.ceil(game.timer / STEP) + 60;
  for (let i = 0; i < budget && game.phase === 'combat'; i++) {
    game.step(STEP, defenseInput(game));
    game.events.length = 0;
  }
}

function expectFresh(game: Game) {
  expect(game.phase).toBe('prep');
  expect(game.points).toBe(36);
  expect(game.wave).toBe(1);
  expect(game.map.district).toBe('croatia');
  expect(game.pressure).toBe(0);
  expect(game.completed).toBe(0);
  expect(game.liters).toBe(0);
  expect(Object.values(game.levels).every((level) => level === 0)).toBe(true);
  expect(game.deployables).toHaveLength(0);
  expect(game.enemies).toHaveLength(0);
  expect(game.map.tiles.every((tile) => !tile.claimed && tile.dirt === 0)).toBe(true);
  expect(game.player.hp).toBe(100);
  expect(game.player.tank).toBe(300);
  expect(game.player.water).toBe(game.player.tank);
}

describe('street shift', () => {
  test('a wave-end equipment choice immediately enters prep and retains progress', () => {
    const standard = new Game();
    expect(standard.timer).toBe(20);
    standard.skip();
    expect(standard.timer).toBe(90);

    const game = new Game(true);
    tick(game, 9);
    expect(game.phase).toBe('combat');
    tick(game, 11);
    expect(game.phase).toBe('upgrade');
    expect(new Set(game.choices).size).toBe(3);
    const points = game.points;
    const choice = game.choices[0];
    tick(game, 7);
    expect(game.phase).toBe('upgrade');
    expect(game.timer).toBe(0);
    expect(game.completed).toBe(1);
    game.player.nozzle = 'triple';
    expect(game.buyUpgrade(choice)).toBe(true);
    expect(game.phase).toBe('prep');
    expect(game.timer).toBe(9);
    expect(game.wave).toBe(2);
    expect(game.levels[choice]).toBe(1);
    expect(game.completed).toBe(1);
    expect(game.points).toBe(points);
    expect(game.player.nozzle).toBe('triple');
    expect(game.buyUpgrade(choice)).toBe(false);
  });

  test.each([
    { short: false, seconds: 10, minimum: 4 },
    { short: true, seconds: 4, minimum: 5 },
  ])('brings in several enemies early in wave one (short: $short)', ({ short, seconds, minimum }) => {
    const game = new Game(short);
    game.skip();
    tick(game, seconds);
    expect(game.enemies.length).toBeGreaterThanOrEqual(minimum);
    expect(game.enemies.some((enemy) => enemy.x < 0)).toBe(true);
    expect(game.enemies.some((enemy) => enemy.x > 0)).toBe(true);
  });

  test('moves on the grid, cleans with the finite hose, and refills at a public tap', () => {
    const game = new Game();
    tick(game, 0.92, { ...idle, x: -1 });
    expect(game.player.x).toBeCloseTo(-4.315, 2);
    tick(game, 0.37, { ...idle, z: -1 });
    expect(game.interaction?.kind).toBe('refill');
    game.skip();
    const target = { x: -4.5, z: -2.5 };
    const tile = game.map.tiles[cellAt(-4.5, 0.5)];
    tile.dirt = 0.89;
    tick(game, 1, { ...idle, aim: target, spray: true });
    expect(tile.dirt).toBeLessThan(0.1);
    expect(tile.wet).toBeGreaterThan(0);
    expect(game.player.nozzle).toBe('narrow');
    expect(game.liters).toBeCloseTo(9 * NOZZLES.narrow.consumption);
    expect(game.player.water).toBeCloseTo(game.player.tank - game.liters);
    // Exercise the final few liters without waiting through an entire wave.
    game.player.water = 10;
    tick(game, 12, { ...idle, aim: target, spray: true, pulse: true });
    expect(game.player.water).toBeGreaterThanOrEqual(0);
    expect(game.player.water).toBeLessThan(0.18);
    expect(distance(game.player, game.player.streamEnd)).toBeGreaterThan(0);
    expect(Number.isFinite(game.liters)).toBe(true);
    // An early pack can drop enough XP to pause for the first field draft.
    const card = game.survivors.choices[0];
    if (card) game.chooseFieldCard(card);
    for (let i = 0; i < 7 / STEP; i++) game.stepPractice(STEP, idle);
    expect(game.player.water).toBe(game.player.tank);
  });

  test('rejects invalid and unaffordable placements without spending points', () => {
    const game = new Game();
    const initial = game.points;
    game.select('sprinkler');
    expect(game.place(game.map.taps[0])).toBe(false);
    expect(game.place(game.map.gates[0])).toBe(false);
    expect(game.place(game.map.buildings[0])).toBe(false);
    expect(game.place(game.player)).toBe(false);
    expect(game.points).toBe(initial);
    expect(build(game, 2.5, 0.5)).toBe(true);
    expect(build(game, 2.5, 0.5)).toBe(false);
    expect(build(game, 2.5, -2.5)).toBe(true);
    expect(game.points).toBe(initial - BUILD.sprinkler.cost * 2);
    expect(build(game, -2.5, 0.5)).toBe(false);
    expect(game.points).toBe(0);
    game.skip();
    expect(game.place({ x: -2.5, z: 0.5 })).toBe(false);
  });

  test('leaves a route to threatened properties and updates the flow after a barrier breaks', () => {
    const game = new Game(true);
    const square = game.map.objectives[2];
    for (const tile of game.map.tiles) {
      if (Math.max(Math.abs(tile.x - square.x), Math.abs(tile.z - square.z)) !== 3) continue;
      tile.solid = !(tile.x === square.x && tile.z < square.z);
    }
    game.select('barrier');
    expect(game.place({ x: square.x, z: square.z - 3 })).toBe(false);
    const detour = { x: square.x + 1, z: square.z - 4 };
    expect(game.place(detour)).toBe(true);
    game.skip();
    const index = cellAt(detour.x, detour.z);
    expect(game.navigation.distance[index]).toBe(-1);
    game.damageBuild(game.deployables[0], BUILD.barrier.hp);
    tick(game, 0.1);
    expect(game.navigation.distance[index]).toBeGreaterThanOrEqual(0);
    expect(game.deployables).toHaveLength(0);
    expect(game.map.gates.every((gate) => game.navigation.distance[cellAt(gate.x, gate.z)] >= 0)).toBe(
      true,
    );
  });

  test('plays ten escalating waves across three districts and resolves into eviction', () => {
    const game = new Game(true);
    const districts: string[] = [];
    let lastPressure = -1;
    for (let wave = 1; wave <= 10; wave++) {
      expect(game.wave).toBe(wave);
      if (!districts.includes(game.map.district)) districts.push(game.map.district);
      expect(game.pressure).toBeGreaterThan(lastPressure);
      const activeTaps = game.map.taps.filter((tap) => tap.active);
      expect(activeTaps).toHaveLength(wave >= 5 ? 1 : 2);
      const routes = new Flow();
      routes.clear();
      routes.seed(cellAt(game.player.x, game.player.z));
      routes.fill(game.blocked);
      expect(activeTaps.some((tap) => routes.distance[cellAt(tap.x, tap.z)] >= 0)).toBe(true);
      if (wave === 7) expect(game.map.tiles.some((tile) => tile.ground === 'construction')).toBe(true);
      lastPressure = game.pressure;
      expect(Object.values(game.levels).reduce((sum, level) => sum + level, 0)).toBe(wave - 1);
      prepareShortWave(game, (input) => game.step(STEP, input));
      runWave(game);
      expect(game.phase).toBe(wave === 10 ? 'eviction' : 'upgrade');
      expect(game.points).toBeGreaterThanOrEqual(0);
      expect(game.player.water).toBeGreaterThanOrEqual(0);
      expect(game.player.water).toBeLessThanOrEqual(game.player.tank);
      if (wave < 10) {
        const choice = upgradePriority.find((id) => game.choices.includes(id)) ?? game.choices[0];
        expect(game.buyUpgrade(choice)).toBe(true);
        expect(game.phase).toBe('prep');
        expect(game.wave).toBe(wave + 1);
      }
    }
    expect(districts).toEqual(['croatia', 'europe', 'canada']);
    expect(game.evicted).toBe(true);
    expect(game.completed).toBe(10);
    expect(game.disabled).toBeGreaterThan(0);
    tick(game, 4.5);
    expect(game.phase).toBe('summary');
    const { total, waves, clean, defense, efficiency, chain } = game.score;
    expect(total).toBeGreaterThan(waves);
    expect(total).toBe(waves + clean + defense + efficiency + chain);
    expectFresh(new Game(game.short));
  });

  test.each(['worker', 'last property'] as const)('evacuates on loss of the %s', (cause) => {
    const game = new Game(true);
    build(game, 2.5, 0.5);
    game.skip();
    if (cause === 'worker') {
      game.player.hp = 0;
    } else {
      for (let i = 0; i < game.map.objectives.length; i++) game.damageObjective(i, 999);
    }

    tick(game, STEP);
    expect(game.phase).toBe('defeat');
    expect(game.evicted).toBe(false);
    expect(game.completed).toBe(0);
    tick(game, 4.5);
    expect(game.phase).toBe('summary');
    expectFresh(new Game(game.short));
  });
});
