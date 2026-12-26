import { expect, test } from 'bun:test';
import type { DistrictMap, Point } from './model';
import { BEARINGS } from './landing';
import {
  cellAt,
  claimConstructionYard,
  DEPTH,
  Flow,
  frontage,
  isLandingFile,
  makeMap,
  WIDTH,
} from './world';
import { districtRadius, outsideTown, rimDistance, TOWN_DEPTH, TOWN_WIDTH } from './island';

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

  test(`${district} joins eight separate, dry landing files to the street network`, () => {
    const map = makeMap(district);
    expect(map.berths.map((berth) => berth.bearing)).toEqual([...BEARINGS]);
    const cells = new Set<number>();
    for (const berth of map.berths) {
      expect(map.gates).toContain(berth.apron);
      expect(berth.files).toHaveLength(3);
      for (const file of berth.files) {
        expect(file).toHaveLength(4);
        for (const point of file) {
          const index = cellAt(point.x, point.z);
          const tile = map.tiles[index];
          expect({ x: tile.x, z: tile.z }).toEqual(point);
          expect(tile.solid || tile.claimed).toBe(false);
          expect(tile.ground).toBe('road');
          expect(isLandingFile(map, point)).toBe(true);
          expect(cells.has(index)).toBe(false);
          cells.add(index);
        }
      }
    }
    expect(isLandingFile(map, map.start)).toBe(false);
  });

  test(`${district} connects the perimeter to all eight approaches and the inner streets`, () => {
    const map = makeMap(district);
    const street = new Flow();
    street.clear();
    street.seed(cellAt(map.start.x, map.start.z));
    street.fill((i) => {
      const { solid, ground } = map.tiles[i];
      return solid || (ground !== 'road' && ground !== 'rail');
    });
    for (const { apron } of map.berths) {
      expect(street.distance[cellAt(apron.x, apron.z)]).toBeGreaterThan(0);
    }
    for (const [i, tile] of map.tiles.entries()) {
      const depth = rimDistance(tile, district);
      if (depth >= 1.3 && depth < 4.3) expect(street.distance[i]).toBeGreaterThan(0);
    }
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
    map.tiles.filter((tile) => !outsideTown(tile) && tile.z === -6.5 && tile.ground === 'road');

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
  test(`${district} preserves civic addresses and opens the rim on all four sides`, () => {
    const map = makeMap(district);
    expect(map.objectives.map(({ x, z }) => [x, z])).toEqual([
      [-6.5, -3.5],
      [6.5, -3.5],
      [0.5, 1.5],
    ]);
    const routes = routesFrom(map, map.start);
    let extension = 0;
    for (const [i, tile] of map.tiles.entries()) {
      const depth = rimDistance(tile, district);
      if (depth < 0) {
        expect(tile.solid && routes[i] < 0).toBe(true);
      } else if (outsideTown(tile) && !tile.solid) {
        extension++;
        expect(routes[i]).toBeGreaterThanOrEqual(0);
      }
    }
    expect(extension).toBeGreaterThan(TOWN_WIDTH * TOWN_DEPTH * 0.5);
    const radius = districtRadius(district);
    for (const [x, z] of [
      [radius - 1.5, 0.5],
      [-radius + 1.5, 0.5],
      [0.5, radius - 1.5],
      [0.5, -radius + 1.5],
    ]) {
      expect(routes[cellAt(x, z)]).toBeGreaterThan(0);
    }
    expect(WIDTH).toBe(DEPTH);
    expect(map.tiles[cellAt(WIDTH / 2 - 1.5, DEPTH / 2 - 1.5)].solid).toBe(true);
  });
}

test('later districts add connected land, with four clear lanes on each cardinal approach', () => {
  let previousArea = 0;
  for (const district of ['croatia', 'europe', 'canada'] as const) {
    const map = makeMap(district);
    const area = routesFrom(map, map.start).filter((d) => d >= 0).length;
    expect(area).toBeGreaterThan(previousArea * 1.2);
    previousArea = area;
    const berth = districtRadius(district) - 2.5;
    for (let d = 0.5; d <= berth; d++) {
      for (const lane of [-1.5, -0.5, 0.5, 1.5]) {
        for (const sign of [-1, 1]) {
          expect(map.tiles[cellAt(sign * d, lane)].solid).toBe(false);
          expect(map.tiles[cellAt(lane, sign * d)].solid).toBe(false);
        }
      }
    }
  }
});

test('two four-lane crossings link the rail apron and the Canadian yard has a clear central run', () => {
  const freight = makeMap('europe');
  for (let x = -14.5; x < 9; x++) {
    expect(freight.tiles[cellAt(x, -18.5)].ground).toBe('rail');
    for (let z = -16.5; z < -14; z++)
      expect(freight.tiles[cellAt(x, z)].solid).toBe(Math.abs(x) >= 2 && Math.abs(x + 10) >= 2);
  }
  const mill = makeMap('canada');
  for (const z of [12.5, 18.5]) expect(mill.tiles[cellAt(10.5, z)].solid).toBe(true);
  for (let x = 5.5; x < 17; x++) expect(mill.tiles[cellAt(x, 15.5)].solid).toBe(false);
});
