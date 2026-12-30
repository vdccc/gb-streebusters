import { describe, expect, test } from 'bun:test';
import { CampaignPilot, idle, upgradePriority } from '../scripts/qa-drive';
import { conductingCells } from './conduction';
import { BUILD } from './content';
import { Game, STEP } from './game';
import type { Input } from './model';
import { NOZZLES } from './nozzles';
import { cellAt, distance, Flow, WIDTH } from './world';

function tick(game: Game, seconds: number, input: Input = idle) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) game.step(STEP, input);
  game.events.length = 0;
}

function build(game: Game, x: number, z: number) {
  if (game.build !== 'sprinkler') game.select('sprinkler');
  return game.place({ x, z });
}

function runWave(game: Game, pilot: CampaignPilot) {
  pilot.prepare(game, (input) => game.step(STEP, input));
  const budget = Math.ceil((game.receiver || game.yokai ? 60 : game.timer) / STEP) + 60;
  for (let i = 0; i < budget && game.phase === 'combat'; i++) {
    game.step(STEP, pilot.input(game));
    game.events.length = 0;
  }
}

function expectFresh(game: Game) {
  expect(game.phase).toBe('prep');
  expect(game.points).toBe(36);
  expect(game.wave).toBe(1);
  expect(game.yokai).toBeUndefined();
  expect(game.receiver).toBeUndefined();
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
    expect(game.survivors.choices).toHaveLength(0);
    for (let i = 0; i < 7 / STEP; i++) game.stepPractice(STEP, idle);
    expect(game.player.water).toBe(game.player.tank);
  });

  test('field works fit on clear frontage and beside services without a setback', () => {
    const game = new Game();
    game.select('sprinkler');
    for (const point of [game.map.gates[0], { x: -4.5, z: 4.5 }, { x: -5.5, z: 5.5 }])
      expect(game.placementAt(point)?.valid).toBe(true);
    game.select('barrier');
    for (const point of [
      { x: -7.5, z: -1.5 },
      { x: 7.5, z: -1.5 },
      { x: 1.5, z: 0.5 },
    ])
      expect(game.place(point)).toBe(true);
  });

  test('rejects invalid and unaffordable placements without spending points', () => {
    const game = new Game();
    const initial = game.points;
    game.select('sprinkler');
    expect(game.place(game.map.taps[0])).toBe(false);
    expect(game.place(game.map.helper)).toBe(false);
    expect(game.place(game.map.objectives[2])).toBe(false);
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

  test('the starting budget buys a walkable Switchbox and sprinkler but not another head', () => {
    const game = new Game();
    const site = { x: 2.5, z: 0.5 };
    const cell = cellAt(site.x, site.z);
    game.select('cabinet');
    for (const blocked of [game.map.helper, game.map.taps[0], game.player, game.map.buildings[0]]) {
      expect(game.place(blocked)).toBe(false);
    }
    expect(game.points).toBe(36);
    expect(game.place(site)).toBe(true);
    expect(game.obstacle(cell)?.kind).toBe('cabinet');
    expect(game.blocked(cell)).toBe(false);
    expect(build(game, site.x, site.z)).toBe(false);
    expect(build(game, 3.5, 0.5)).toBe(true);
    expect(game.points).toBe(4);
    game.select('cabinet');
    expect(game.place({ x: -2.5, z: 0.5 })).toBe(false);
    expect(game.points).toBe(4);
  });

  test('leaves a route to threatened properties and updates the flow after a barrier breaks', () => {
    const game = new Game(true);
    const square = game.map.objectives[2];
    for (const tile of game.map.tiles) {
      if (Math.max(Math.abs(tile.x - square.x), Math.abs(tile.z - square.z)) !== 2.5) continue;
      tile.solid = !(tile.x === square.x + 0.5 && tile.z < square.z);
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

  test('plays nineteen short waves, clears both unnumbered duels and earns one eviction', () => {
    const game = new Game(true);
    const pilot = new CampaignPilot();
    const districts: string[] = [];
    let lastPressure = -1;
    for (let wave = 1; wave <= 19; wave++) {
      expect(game.wave).toBe(wave);
      if (!districts.includes(game.map.district)) districts.push(game.map.district);
      expect(game.pressure).toBeGreaterThan(lastPressure);
      const activeTaps = game.map.taps.filter((tap) => tap.active);
      expect(activeTaps).toHaveLength(wave >= 5 && wave <= 10 ? 1 : 2);
      const routes = new Flow();
      routes.clear();
      routes.seed(cellAt(game.player.x, game.player.z));
      routes.fill(game.blocked);
      expect(activeTaps.some((tap) => routes.distance[cellAt(tap.x, tap.z)] >= 0)).toBe(true);
      if (wave === 7) expect(game.map.tiles.some((tile) => tile.ground === 'construction')).toBe(true);
      lastPressure = game.pressure;
      expect(Object.values(game.levels).reduce((sum, level) => sum + level, 0)).toBe(
        wave - (wave > 10 ? 2 : 1),
      );
      runWave(game, pilot);
      expect(game.phase).toBe(wave === 10 || wave === 19 ? 'prep' : 'upgrade');
      expect(game.completed).toBe(wave);
      expect(game.points).toBeGreaterThanOrEqual(0);
      expect(game.player.water).toBeGreaterThanOrEqual(0);
      expect(game.player.water).toBeLessThanOrEqual(game.player.tank);
      if (wave === 10) {
        expect(game.yokai?.berserk).toBe(false);
        const boss = game.yokai!;
        runWave(game, pilot);
        expect(boss.parts.core.hp).toBe(0);
        expect(game.yokai).toBeUndefined();
        expect(game.evicted).toBe(false);
        expect(game.completed).toBe(10);
        expect(game.phase).toBe('prep');
        expect(game.map.district).toBe('lockworks');
      } else if (wave !== 19) {
        const choice = upgradePriority.find((id) => game.choices.includes(id)) ?? game.choices[0];
        expect(game.buyUpgrade(choice)).toBe(true);
        expect(game.phase).toBe('prep');
        expect(game.wave).toBe(wave + 1);
      }
    }
    expect(districts).toEqual(['croatia', 'europe', 'canada', 'lockworks', 'exchange', 'spillway']);
    expect(game.evicted).toBe(false);
    const receiver = game.receiver!;
    const machines = game.disabled;
    const health = game.map.objectives.reduce((sum, lot) => sum + lot.hp, 0);
    runWave(game, pilot);
    expect(receiver.breakOrder).toEqual([2, 1, 3]);
    expect(game.disabled).toBe(machines + 1);
    expect(game.map.objectives.reduce((sum, lot) => sum + lot.hp, 0)).toBe(health - 5);
    expect(game.phase).toBe('eviction');
    expect(game.evicted).toBe(true);
    expect(game.completed).toBe(19);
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

describe('Switchbox footprint', () => {
  function circuit() {
    const { map } = new Game();
    const cells = new Int16Array(25);
    const parents = new Int8Array(25);
    const depths = new Uint8Array(25);
    const closed = new Set<number>();
    const blocked = (cell: number) => closed.has(cell);
    function trace(source: number, requireWet = true) {
      const count = conductingCells(map, source, blocked, cells, parents, depths, requireWet);
      return Array.from(cells.slice(0, count));
    }
    return { trace, parents, depths, closed, tiles: map.tiles };
  }

  test('the wet diamond has unique cells, shortest paths and NESW tie breaking', () => {
    const { tiles, trace, parents, depths } = circuit();
    const source = cellAt(0, 0);
    for (const tile of tiles) Object.assign(tile, { solid: false, wet: 0.25, dirt: 1 });
    const cells = trace(source);
    expect(new Set(cells).size).toBe(25);
    expect(cells.slice(0, 5)).toEqual([source, source - WIDTH, source + 1, source + WIDTH, source - 1]);
    expect(parents[0]).toBe(-1);
    expect(depths[0]).toBe(0);
    expect(parents[cells.indexOf(source - WIDTH + 1)]).toBe(1);
    for (let i = 1; i < cells.length; i++) {
      const tile = tiles[cells[i]];
      const parent = parents[i];
      expect(parent).toBeLessThan(i);
      expect(distance(tile, tiles[cells[parent]])).toBe(1);
      expect(depths[i]).toBe(depths[parent] + 1);
      expect(depths[i]).toBe(Math.abs(tile.x - 0.5) + Math.abs(tile.z - 0.5));
      expect(depths[i]).toBeLessThanOrEqual(3);
    }
  });

  test('neither direction wraps at the grid seam, even on flooded exterior cells', () => {
    const { tiles, trace } = circuit();
    const seam = WIDTH * 2;
    for (const i of [seam - 1, seam]) Object.assign(tiles[i], { wet: 1, solid: false });
    expect(trace(seam - 1)).toEqual([seam - 1]);
    expect(trace(seam)).toEqual([seam]);
    expect(trace(-1)).toEqual([]);
    expect(trace(tiles.length)).toEqual([]);
  });

  test('only preview ignores dryness; neither mode can traverse closed sources or gaps', () => {
    const { tiles, trace, closed } = circuit();
    const start = cellAt(2.5, 0.5);
    const middle = start + 1;
    const end = start + 2;
    for (const i of [start, middle, end]) tiles[i].wet = 1;
    expect(trace(start)).toEqual([start, middle, end]);
    tiles[middle].wet = 0.249;
    expect(trace(start)).toEqual([start]);
    expect(trace(middle)).toEqual([]);
    expect(trace(start, false)).toContain(end);
    tiles[middle].wet = 1;

    for (const cause of ['claimed', 'solid', 'blocked'] as const) {
      if (cause === 'blocked') closed.add(middle);
      else tiles[middle][cause] = true;
      for (const wet of [true, false]) {
        expect(trace(middle, wet)).toEqual([]);
        expect(trace(start, wet)).not.toContain(end);
      }
      Object.assign(tiles[middle], { claimed: false, solid: false });
    }
  });
});

test('property repairs bill only living damaged lots and require the complete bulk price', () => {
  const g = new Game();
  const [a, b, c] = g.map.objectives;
  a.hp -= 96;
  b.hp -= 32;
  c.hp = 0;
  expect(g.repairProperties(2)).toBe(false);
  expect(g.repairProperties(0)).toBe(true);
  expect(a.hp).toBe(a.capacity - 31);
  expect(g.points).toBe(26);
  expect(g.propertyRepairCost()).toBe(20);
  g.points = 19;
  expect(g.repairProperties()).toBe(false);
  expect(g.points).toBe(19);
  g.points = 20;
  expect(g.repairProperties()).toBe(true);
  expect([a.hp, b.hp, c.hp, g.points]).toEqual([a.capacity, b.capacity, 0, 0]);
  g.skip();
  g.points = 100;
  b.hp--;
  expect(g.repairProperties()).toBe(false);
});
