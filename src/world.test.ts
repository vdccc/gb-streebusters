import { expect, test } from 'bun:test';
import type { DistrictMap, Point } from './model';
import { cellAt, claimConstructionYard, DEPTH, Flow, frontage, makeMap, WIDTH } from './world';
import { ISLAND_RADIUS, outsideTown, shoreDistance, TOWN_DEPTH, TOWN_WIDTH } from './island';

function routesFrom(map: DistrictMap, from: Point) {
  const index = cellAt(from.x, from.z);
  expect(map.tiles[index].solid).toBe(false);
  const routes = new Flow();
  routes.clear();
  routes.seed(index);
  routes.fill((i) => map.tiles[i].solid);
  return routes.distance;
}

function expectOpenRoutes(map: DistrictMap) {
  const worker = routesFrom(map, map.start);
  for (const gate of map.gates) {
    expect(worker[cellAt(gate.x, gate.z)]).toBeGreaterThanOrEqual(0);
    const routes = routesFrom(map, gate);
    for (const objective of map.objectives) {
      expect(map.tiles.some((tile, i) => routes[i] >= 0 && frontage(objective, tile))).toBe(true);
    }
  }
  for (const service of [map.helper, ...map.taps.filter((tap) => tap.active)]) {
    expect(worker[cellAt(service.x, service.z)]).toBeGreaterThanOrEqual(0);
  }
}

for (const district of ['croatia', 'europe', 'canada'] as const) {
  test(`${district} connects every gate to each objective and the worker to public services`, () => {
    expectOpenRoutes(makeMap(district));
  });
}

test('keeps the Croatian courtyard walkable between terrace walls', () => {
  const map = makeMap('croatia');
  const middle = cellAt(-11.5, 8.5);
  const worker = routesFrom(map, map.start);

  expect(map.tiles[middle].ground).toBe('paving');
  expect(worker[middle]).toBeGreaterThanOrEqual(0);
  expect(map.tiles[cellAt(-10.5, 8.5)].solid).toBe(true);
  expect(map.tiles[cellAt(-11.5, 10.5)].solid).toBe(true);
});

test('gives each district distinct streets and infrastructure', () => {
  const croatia = makeMap('croatia');
  const europe = makeMap('europe');
  const canada = makeMap('canada');
  const avenue = (map: DistrictMap) =>
    map.tiles.filter((tile) => tile.z === -6.5 && tile.ground === 'road');

  expect(avenue(europe).length).toBeGreaterThan(avenue(croatia).length);
  expect(avenue(canada).length).toBeGreaterThan(avenue(europe).length);
  expect(europe.gates.length).toBeGreaterThan(croatia.gates.length);
  expect(europe.objectives[2].w).toBeGreaterThan(croatia.objectives[2].w);
  expect(
    europe.tiles
      .filter((tile) => !outsideTown(tile))
      .every((tile) => (tile.ground === 'rail') === (tile.z === -0.5)),
  ).toBe(true);
  expect(canada.tiles.some((tile) => tile.ground === 'garden' && tile.solid)).toBe(true);
  expect(canada.taps.map((tap) => tap.active)).toEqual([true, false]);
});

test('claims an open Canadian yard without consuming snowbanks or public services', () => {
  const map = makeMap('canada');
  claimConstructionYard(map);
  const site = map.tiles[cellAt(6.5, 9.5)];
  const bank = map.tiles[cellAt(13.5, 9.5)];

  expect(site.ground).toBe('construction');
  expect(site.claimed).toBe(true);
  expect(bank.solid).toBe(true);
  expect(bank.claimed).toBe(false);
  for (const point of [map.start, map.helper, map.taps[0], ...map.gates]) {
    expect(map.tiles[cellAt(point.x, point.z)].claimed).toBe(false);
  }
  expectOpenRoutes(map);
  expect(makeMap('canada').tiles.some((tile) => tile.claimed)).toBe(false);
});

for (const district of ['croatia', 'europe', 'canada'] as const) {
  test(`${district} preserves civic addresses and opens the coast on all four sides`, () => {
    const map = makeMap(district);
    expect(map.objectives.map(({ x, z }) => [x, z])).toEqual([
      [-6.5, -3.5],
      [6.5, -3.5],
      [0.5, 1.5],
    ]);
    const routes = routesFrom(map, map.start);
    let extension = 0;
    for (const [i, tile] of map.tiles.entries()) {
      const depth = shoreDistance(tile);
      if (depth < 0) {
        expect(tile.solid && routes[i] < 0).toBe(true);
      } else if (outsideTown(tile) && !tile.solid) {
        extension++;
        expect(routes[i]).toBeGreaterThanOrEqual(0);
      }
    }
    expect(extension).toBeGreaterThan(TOWN_WIDTH * TOWN_DEPTH * 0.5);
    for (const [x, z] of [
      [ISLAND_RADIUS - 1.5, 0.5],
      [-ISLAND_RADIUS + 1.5, 0.5],
      [0.5, ISLAND_RADIUS - 1.5],
      [0.5, -ISLAND_RADIUS + 1.5],
    ]) {
      expect(routes[cellAt(x, z)]).toBeGreaterThan(0);
    }
    expect(WIDTH).toBe(DEPTH);
    expect(map.tiles[cellAt(WIDTH / 2 - 1.5, DEPTH / 2 - 1.5)].solid).toBe(true);
  });
}
