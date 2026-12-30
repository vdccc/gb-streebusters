import { cellAt, DEPTH, Flow, frontage, WIDTH } from '../grid';
import { outerGround, outsideTown, rimDistance } from '../island';
import { BEARINGS, berthFor } from '../landing';
import type { DistrictMap, Objective, Point, Surrounding, Tile } from '../model';
import type { ExtraDistrict } from '../progression';

/** Inclusive bounds on tile centers, ordered west, north, east, south. */
export type Rect = readonly [number, number, number, number];
export type Region = Rect | { center: Point; radius: number; width: number };
type Lot = Point & { name: string };
export type Hazard =
  | { kind: 'current'; bounds: Rect; direction: 1 | -1 }
  | { kind: 'freight'; bounds: Rect }
  | { kind: 'header'; bounds: Rect };

export interface DistrictLayout<D extends ExtraDistrict = ExtraDistrict> {
  district: D;
  properties: readonly [Lot, Lot, Lot];
  solids: readonly { bounds: Rect; shotTransparent?: true }[];
  taps: readonly [Point, Point];
  start: Point;
  helper: Point;
  streets: readonly Region[];
  reservations: readonly Region[];
  hazards: readonly Hazard[];
}

export type DistrictTile = Tile & { reserved?: true; shotTransparent?: true };
export type BuiltDistrict<D extends ExtraDistrict = ExtraDistrict> = Omit<
  DistrictMap,
  'district' | 'tiles'
> & {
  district: D;
  tiles: DistrictTile[];
  hazards: readonly Hazard[];
};

function contains(region: Region, x: number, z: number) {
  if ('center' in region) {
    const distance = Math.hypot(x - region.center.x, z - region.center.z);
    return Math.abs(distance - region.radius) <= region.width / 2;
  }
  return x >= region[0] && z >= region[1] && x <= region[2] && z <= region[3];
}

function terrain(layout: DistrictLayout, index: number): DistrictTile {
  const x = (index % WIDTH) - WIDTH / 2 + 0.5;
  const z = Math.floor(index / WIDTH) - DEPTH / 2 + 0.5;
  const tile: DistrictTile = { x, z, ground: 'paving', solid: false, dirt: 0, wet: 0, claimed: false };
  const edge = rimDistance(tile, layout.district);
  if (edge < 0) {
    tile.solid = true;
    return tile;
  }

  const perimeter = Math.abs(Math.max(Math.abs(x), Math.abs(z)) - 13.5) <= 1;
  if (perimeter || layout.streets.some((street) => contains(street, x, z))) tile.ground = 'road';
  else if (outsideTown(tile)) tile.ground = outerGround(tile, layout.district, edge);

  const wall = layout.solids.find(({ bounds }) => contains(bounds, x, z));
  tile.solid =
    !!wall || layout.properties.some((lot) => Math.abs(x - lot.x) <= 1 && Math.abs(z - lot.z) <= 1);
  if (wall?.shotTransparent) {
    tile.shotTransparent = true;
    tile.ground = 'rail';
  }
  if (
    layout.reservations.some((area) => contains(area, x, z)) ||
    layout.hazards.some(({ bounds }) => contains(bounds, x, z))
  )
    tile.reserved = true;
  return tile;
}

/** Check connectivity once from the start: all destinations share the same undirected grid. */
function checkRoutes(map: BuiltDistrict) {
  const flow = new Flow();
  flow.clear();
  flow.seed(cellAt(map.start.x, map.start.z));
  flow.fill((index) => map.tiles[index].solid);
  for (const point of [map.helper, ...map.taps, ...map.gates]) {
    if (flow.distance[cellAt(point.x, point.z)] < 0)
      throw new Error(`Unreachable service or landing at ${point.x}, ${point.z}`);
  }
  for (const lot of map.objectives) {
    if (!map.tiles.some((tile, index) => flow.distance[index] >= 0 && frontage(lot, tile))) {
      throw new Error(`Unreachable property: ${lot.name}`);
    }
  }
}

export function buildDistrict<D extends ExtraDistrict>(
  layout: DistrictLayout<D>,
  surrounding: Surrounding = 'island',
): BuiltDistrict<D> {
  const { district, hazards } = layout;
  const objectives = layout.properties.map((lot, style): Objective => {
    const capacity = style === 2 ? 170 : 150;
    return { ...lot, style, w: 3, d: 3, capacity, hp: capacity };
  });
  const tiles = Array.from({ length: WIDTH * DEPTH }, (_, i) => terrain(layout, i));
  const berths = BEARINGS.map((bearing) => berthFor(district, bearing, surrounding));

  function reserve(x: number, z: number) {
    const tile = tiles[cellAt(x, z)];
    if (!tile || tile.solid) throw new Error(`Blocked service or landing at ${x}, ${z}`);
    tile.reserved = true;
    return tile;
  }

  reserve(layout.start.x, layout.start.z);
  reserve(layout.helper.x, layout.helper.z);
  for (const tap of layout.taps) {
    for (let x = tap.x - 1; x <= tap.x + 1; x++) {
      for (let z = tap.z - 1; z <= tap.z + 1; z++) reserve(x, z);
    }
  }
  for (const berth of berths) {
    for (const file of berth.files) {
      for (const point of file) reserve(point.x, point.z).landingFile = true;
    }
  }

  const map: BuiltDistrict<D> = {
    district,
    surrounding,
    hazards,
    tiles,
    objectives,
    berths,
    buildings: [],
    gates: berths.map(({ apron }) => apron),
    taps: layout.taps.map((tap) => ({ ...tap, active: true })),
    helper: { ...layout.helper },
    start: { ...layout.start },
  };
  checkRoutes(map);
  return map;
}
