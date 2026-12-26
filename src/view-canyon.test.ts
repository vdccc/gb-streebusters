import { expect, test } from 'bun:test';
import { Raycaster } from 'three';
import { Canyon } from './view-canyon';
import { sculpt } from './view-craft';
import { paintCanyonPads } from './view-wharves';
import { makeMap } from './world';

for (const district of ['croatia', 'europe', 'canada'] as const) {
  test(`${district} canyon has level landing files and launch roads separated by open air`, () => {
    const map = makeMap(district, 'canyon');
    const canyon = new Canyon(district);
    const pads = sculpt((paint) => paintCanyonPads(paint, map));
    const surfaces = [canyon.group, pads];
    const probe = new Raycaster();
    probe.ray.direction.set(0, -1, 0);
    function height(x: number, z: number) {
      probe.ray.origin.set(x, 15, z);
      return probe.intersectObjects(surfaces)[0].point.y;
    }

    for (const { lip, outward, files } of map.berths) {
      for (const [first] of files) {
        const y = height(first.x, first.z);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(0.03);
      }
      expect(height(lip.x + outward.x * 4, lip.z + outward.z * 4)).toBeLessThan(-8);
      for (const u of [-1.4, 1.4]) {
        for (const v of [8, 10, 16]) {
          const x = lip.x + outward.x * v - outward.z * u;
          const z = lip.z + outward.z * v + outward.x * u;
          expect(height(x, z)).toBeCloseTo(0, 2);
        }
      }
    }
    pads.geometry.dispose();
    canyon.dispose();
  });
}
