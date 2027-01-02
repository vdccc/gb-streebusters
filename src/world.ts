import { extensionDistrict } from './progression';
import { buildDistrict } from './expansion/layout';
import { LOCKWORKS } from './expansion/lockworks';
import { EXCHANGE } from './expansion/exchange';
import { SPILLWAY } from './expansion/spillway';
import type {
  Building,
  District,
  DistrictMap,
  Ground,
  Objective,
  Point,
  Surrounding,
  Tile,
} from './model';

import { t } from './i18n';
import { canal, outerGround, outsideTown, rimDistance } from './island';
import { WIDTH, DEPTH, cellAt } from './grid';
import { BEARINGS, berthFor } from './landing';

export { WIDTH, DEPTH, NO_CELL, cellAt, frontage, Flow } from './grid';
const SIZE = WIDTH * DEPTH;

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function districtFor(wave: number): District {
  return extensionDistrict(wave) ?? (wave <= 3 ? 'croatia' : wave <= 6 ? 'europe' : 'canada');
}

function structure(x: number, z: number, w: number, d: number, style: number): Building {
  return { x, z, w, d, style };
}

function property(
  x: number,
  z: number,
  name: string,
  capacity: number,
  style: number,
  width = 3,
): Objective {
  return { ...structure(x, z, width, 3, style), name, hp: capacity, capacity };
}

const blocks = {
  croatia: () => [
    structure(-11.5, -9.5, 5, 3, 0),
    structure(-4, -10, 4, 2, 1),
    structure(10.5, -9.5, 5, 3, 2),
    structure(-10, 8.5, 2, 3, 2),
    structure(-11.5, 10.5, 3, 1, 1),
    structure(9.5, 9.5, 5, 3, 0),
  ],
  europe: () => [
    structure(-11, -9, 4, 4, 1),
    structure(-5.5, -9, 3, 4, 2),
    structure(10.5, -9, 5, 4, 0),
    structure(-11.5, 9.5, 3, 3, 2),
    structure(9, 9.5, 4, 3, 1),
  ],
  canada: () => [
    structure(-10, -9.5, 6, 3, 1),
    structure(10, -9.5, 6, 3, 2),
    structure(-11, 9.5, 4, 3, 0),
    structure(11, 6, 4, 2, 0),
  ],
};

export const objectiveNames = {
  lockworks: LOCKWORKS.properties.map((lot) => lot.name),
  exchange: EXCHANGE.properties.map((lot) => lot.name),
  spillway: SPILLWAY.properties.map((lot) => lot.name),
  croatia: [
    t('Marina Flats', 'Дома у порта'),
    t('Old Post House', 'Старая почта'),
    t('Market Square', 'Рыночная площадь'),
  ],
  europe: [
    t('Co-op Housing', 'Жилой кооператив'),
    t('Tram Depot', 'Трамвайное депо'),
    t('Union Square', 'Площадь Союза'),
  ],
  canada: [
    t('Northbank Co-op', 'ЖК «Северный берег»'),
    t('Maple Court', 'Кленовый двор'),
    t('Library Commons', 'Библиотека'),
  ],
};

export const streetWidths = {
  lockworks: { avenue: 3, cross: 3 },
  exchange: { avenue: 3, cross: 3 },
  spillway: { avenue: 3, cross: 3 },
  croatia: { avenue: 2, cross: 2 },
  europe: { avenue: 3, cross: 2 },
  canada: { avenue: 4, cross: 3 },
};

function snowbank({ x, z }: Point) {
  const edge = !outsideTown({ x, z }) && Math.abs(x) >= 13.5 && Math.abs(z) >= 5.5;
  const drift = Math.abs(x) >= 3.5 && Math.abs(x) <= 5.5 && z === -8.5;
  return edge || drift;
}

function constructionYard({ x, z }: Point) {
  return x >= 5 && x < 15 && z >= 7 && z < 12;
}

function groundAt(district: District, at: Point, square: Objective): Ground {
  const x = Math.abs(at.x);
  const z = Math.abs(at.z);
  const { avenue, cross } = streetWidths[district];

  if (district === 'europe' && at.z === -0.5) return 'rail';
  if (inside(square, at.x, at.z)) return 'paving';
  if (x < avenue || z < cross) return 'road';
  // Keep the side approaches clear, even between the homes and the old town walls.
  if ((at.z === -5.5 && x > 4) || (at.z >= 3 && at.z < 5 && x > 7)) return 'road';
  if (district === 'croatia' && at.z > 3 && at.x < -11 && at.x > -14) return 'paving';
  if (district === 'canada' && constructionYard(at)) return 'paving';
  return x > 9 && z > 3 ? 'garden' : 'paving';
}

function tileAt(
  index: number,
  district: District,
  buildings: Building[],
  objectives: Objective[],
): Tile {
  const x = (index % WIDTH) - WIDTH / 2 + 0.5;
  const z = Math.floor(index / WIDTH) - DEPTH / 2 + 0.5;
  const tile: Tile = { x, z, ground: 'paving', solid: false, dirt: 0, wet: 0, claimed: false };
  const edge = rimDistance(tile, district);
  if (edge < 0) {
    tile.solid = true;
    return tile;
  }
  if (outsideTown(tile)) {
    tile.ground = outerGround(tile, district, edge);
    if (district === 'europe' && canal(tile) === 'water') tile.solid = true;
    if (district === 'canada' && (z === 12.5 || z === 18.5) && x > 9 && x < 13) tile.solid = true;
    // The European tram sits on its siding rather than in the through street.
    if (district === 'europe' && z === -2.5 && Math.abs(x - 16.8) < 1.35) tile.solid = true;
    return tile;
  }
  const bank = district === 'canada' && snowbank(tile);
  tile.solid =
    bank ||
    buildings.some((lot) => inside(lot, x, z)) ||
    inside(objectives[0], x, z) ||
    inside(objectives[1], x, z);
  if (bank) tile.ground = 'garden';
  else if (!tile.solid) tile.ground = groundAt(district, tile, objectives[2]);
  return tile;
}

export function surroundingFor(district: District, route: number): Surrounding {
  const bit =
    district === 'croatia' || district === 'lockworks'
      ? 1
      : district === 'europe' || district === 'exchange'
        ? 2
        : 4;
  return route & bit ? 'canyon' : 'island';
}

export function makeMap(district: District, surrounding: Surrounding = 'island'): DistrictMap {
  if (district === 'lockworks') return buildDistrict(LOCKWORKS, surrounding);
  if (district === 'exchange') return buildDistrict(EXCHANGE, surrounding);
  if (district === 'spillway') return buildDistrict(SPILLWAY, surrounding);
  const buildings = blocks[district]();
  const [west, east, square] = objectiveNames[district];
  const objectives = [
    property(-7.5, -3.5, west, 150, 0),
    property(7.5, -3.5, east, 150, 1),
    property(0, 0, square, 170, 2, district === 'europe' ? 5 : 3),
  ];
  const tiles = Array.from({ length: SIZE }, (_, index) =>
    tileAt(index, district, buildings, objectives),
  );
  const gates = [
    { x: -14.5, z: -0.5 },
    { x: 14.5, z: -0.5 },
    { x: 0.5, z: -11.5 },
    { x: 0.5, z: 11.5 },
  ];
  if (district === 'europe') gates.push({ x: -14.5, z: 4.5 }, { x: 14.5, z: -4.5 });

  const berths = BEARINGS.map((bearing) => berthFor(district, bearing, surrounding));
  for (const berth of berths) {
    gates.push(berth.apron);
    for (const file of berth.files) {
      for (const point of file) tiles[cellAt(point.x, point.z)].landingFile = true;
    }
  }

  return {
    district,
    surrounding,
    tiles,
    buildings,
    objectives,
    taps: [
      { x: -4.5, z: 3.5, active: true },
      { x: 5.5, z: 4.5, active: district !== 'canada' },
    ],
    helper: { x: -5.5, z: 6.5 },
    start: { x: 0.5, z: 5.5 },
    gates,
    berths,
  };
}

export function isLandingFile(map: DistrictMap, point: Point) {
  return map.tiles[cellAt(point.x, point.z)]?.landingFile === true;
}

export function claimConstructionYard(map: DistrictMap) {
  for (const tile of map.tiles) {
    if (tile.solid || tile.landingFile || !constructionYard(tile)) continue;
    tile.ground = 'construction';
    tile.claimed = true;
  }
}

function inside(b: Building, x: number, z: number) {
  return Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2;
}
