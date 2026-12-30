import { expect, test } from 'bun:test';
import { cellAt } from '../grid';
import { districtRadius } from '../island';
import { buildDistrict, type DistrictLayout } from './layout';

const layout: DistrictLayout = {
  district: 'exchange',
  properties: [
    { x: -8.5, z: 8.5, name: 'West' },
    { x: 8.5, z: 8.5, name: 'East' },
    { x: 0.5, z: -9.5, name: 'Office' },
  ],
  start: { x: -3.5, z: 6.5 },
  helper: { x: 3.5, z: 6.5 },
  taps: [
    { x: 0.5, z: 6.5 },
    { x: 0.5, z: -6.5 },
  ],
  streets: [[-14.5, 3.5, 14.5, 5.5]],
  solids: [{ bounds: [-9.5, -0.5, 9.5, 0.5], shotTransparent: true }],
  reservations: [[-12.5, -14.5, -10.5, 14.5]],
  hazards: [{ kind: 'freight', bounds: [-9.5, -0.5, 9.5, 0.5] }],
};

test('all three lots are solid, only the fence permits shots, both taps have clear aprons', () => {
  const map = buildDistrict(layout);
  expect(map.objectives.map((lot) => lot.hp)).toEqual([150, 150, 170]);
  for (const lot of map.objectives) {
    const tile = map.tiles[cellAt(lot.x + 1, lot.z + 1)];
    expect(tile.solid).toBe(true);
    expect(tile.shotTransparent).toBeUndefined();
  }
  expect(map.tiles[cellAt(9.5, -0.5)]).toMatchObject({
    solid: true,
    reserved: true,
    shotTransparent: true,
  });
  expect(map.tiles[cellAt(-10.5, 0.5)]).toMatchObject({ solid: false, reserved: true });
  for (const tap of map.taps) {
    expect(tap.active).toBe(true);
    for (const dx of [-1, 0, 1]) {
      for (const dz of [-1, 0, 1]) {
        expect(map.tiles[cellAt(tap.x + dx, tap.z + dz)]).toMatchObject({
          solid: false,
          reserved: true,
        });
      }
    }
  }
  expect(map.tiles[cellAt(0.5, 3.5)].ground).toBe('road');
  expect(map.tiles[cellAt(0.5, 2.5)].ground).toBe('paving');
  expect(map.tiles[cellAt(2.5, -14.5)].ground).toBe('road');
});

test('each rim supports eight unobstructed approaches in both surroundings', () => {
  for (const district of ['lockworks', 'exchange', 'spillway'] as const) {
    for (const surrounding of ['island', 'canyon'] as const) {
      const map = buildDistrict({ ...layout, district }, surrounding);
      expect(map.berths).toHaveLength(8);
      expect(map.berths[0].apron.z).toBe(2.5 - districtRadius(district));
      for (const berth of map.berths) {
        expect(berth.transport === 'ship').toBe(surrounding === 'island');
        for (const point of berth.files.flat()) {
          expect(map.tiles[cellAt(point.x, point.z)]).toMatchObject({
            solid: false,
            reserved: true,
            landingFile: true,
          });
        }
      }
    }
  }
});

test('blocked landings and service routes fail before entering play', () => {
  expect(() => buildDistrict({ ...layout, solids: [{ bounds: [-35.5, -0.5, 35.5, 0.5] }] })).toThrow(
    'Blocked',
  );
  expect(() => buildDistrict({ ...layout, solids: [{ bounds: [-35.5, 2.5, 35.5, 2.5] }] })).toThrow(
    'Unreachable',
  );
});
