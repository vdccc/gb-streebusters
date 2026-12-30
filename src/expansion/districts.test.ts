import { expect, test } from 'bun:test';
import { EXTRA_DISTRICTS } from '../progression';
import { cellAt, districtFor, makeMap, surroundingFor } from '../world';
import { HaulRoutes } from './routes';

for (const [index, district] of EXTRA_DISTRICTS.entries()) {
  test(`${district}: all route masks and all surviving lots retain freight access`, () => {
    expect(districtFor(11 + index * 3)).toBe(district);
    for (let route = 1; route <= 6; route++) {
      const surrounding = surroundingFor(district, route);
      expect(surrounding).toBe(route & (1 << index) ? 'canyon' : 'island');
      const map = makeMap(district, surrounding);
      expect(map.berths).toHaveLength(8);
      expect(map.taps.every((t) => t.active)).toBe(true);
      for (const point of [map.start, map.helper, ...map.taps])
        expect(map.tiles[cellAt(point.x, point.z)].reserved).toBe(true);
      const routes = new HaulRoutes();
      const blocked = (i: number) => map.tiles[i].solid;
      for (let mask = 1; mask <= 7; mask++) {
        map.objectives.forEach((lot, i) => (lot.hp = mask & (1 << i) ? lot.capacity : 0));
        expect(routes.allows(map, blocked, 0, cellAt(-12.5, -12.5))).toBe(true);
      }
      const gate = map.gates[0];
      expect(routes.allows(map, blocked, 0, cellAt(gate.x, gate.z))).toBe(false);
    }
  });
}
