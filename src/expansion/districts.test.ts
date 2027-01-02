import { expect, test } from 'bun:test';
import { cellAt, Flow, frontage } from '../grid';
import { rimDistance } from '../island';
import { EXTRA_DISTRICTS } from '../progression';
import { districtFor, makeMap, surroundingFor } from '../world';

for (const [index, district] of EXTRA_DISTRICTS.entries()) {
  test(`${district}: plain street map is valid across every route and both surrounds`, () => {
    expect(districtFor(11 + index * 3)).toBe(district);
    for (let route = 1; route <= 6; route++) {
      const surrounding = surroundingFor(district, route);
      expect(surrounding).toBe(route & (1 << index) ? 'canyon' : 'island');
      const map = makeMap(district, surrounding);
      expect(map.district).toBe(district);
      expect(map.objectives).toHaveLength(3);
      expect(map.objectives.map((lot) => lot.hp)).toEqual([150, 150, 170]);
      expect(map.taps).toHaveLength(2);
      expect(map.taps.every((tap) => tap.active)).toBe(true);
      expect(map.berths).toHaveLength(8);
      for (const lot of map.objectives) {
        let solid = 0;
        for (let dx = -1; dx <= 1; dx++)
          for (let dz = -1; dz <= 1; dz++) if (map.tiles[cellAt(lot.x + dx, lot.z + dz)].solid) solid++;
        expect(solid).toBe(9);
      }
      const lots = map.objectives;
      expect(
        map.tiles
          .filter((tile) => tile.solid && rimDistance(tile, district) >= 0)
          .every((tile) =>
            lots.some((lot) => Math.abs(tile.x - lot.x) <= 1 && Math.abs(tile.z - lot.z) <= 1),
          ),
      ).toBe(true);
      expect(map.tiles.every((tile) => !tile.shotTransparent && tile.ground !== 'rail')).toBe(true);
      for (const point of [map.start, map.helper, ...map.taps])
        expect(map.tiles[cellAt(point.x, point.z)]).toMatchObject({ reserved: true, solid: false });

      const flow = new Flow();
      flow.clear();
      flow.seed(cellAt(map.start.x, map.start.z));
      flow.fill((i) => map.tiles[i].solid);
      for (const point of [map.helper, ...map.taps, ...map.gates])
        expect(flow.distance[cellAt(point.x, point.z)]).toBeGreaterThanOrEqual(0);
      for (const lot of map.objectives)
        expect(
          map.tiles.some((tile, i) => flow.distance[i] >= 0 && frontage(lot, tile)),
          lot.name,
        ).toBe(true);
    }
  });
}

test('standard districts keep their generated maps', () => {
  expect(districtFor(1)).toBe('croatia');
  expect(districtFor(4)).toBe('europe');
  expect(districtFor(7)).toBe('canada');
  for (const district of ['croatia', 'europe', 'canada'] as const) {
    const map = makeMap(district);
    expect(map.district).toBe(district);
    expect(map.objectives).toHaveLength(3);
    expect(map.taps).toHaveLength(2);
    expect(map.berths).toHaveLength(8);
  }
});
