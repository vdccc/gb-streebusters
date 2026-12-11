import type { Building, District, DistrictMap, Ground, Objective, Point, Tile } from './model';

import { expandedDistrict } from './district-preview';
import { coastGround, ISLAND_RADIUS, outsideTown, shoreDistance } from './island';

export const WIDTH = (ISLAND_RADIUS + 1) * 2;
export const DEPTH = WIDTH;
const SIZE = WIDTH * DEPTH;
export const NO_CELL = -1;

export function cellAt(x: number, z: number) {
  const col = Math.floor(x + WIDTH / 2);
  const row = Math.floor(z + DEPTH / 2);
  return col < 0 || col >= WIDTH || row < 0 || row >= DEPTH ? NO_CELL : row * WIDTH + col;
}

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function districtFor(wave: number): District {
  if (expandedDistrict) return 'croatia';
  return wave <= 3 ? 'croatia' : wave <= 6 ? 'europe' : 'canada';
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
    structure(-10.5, -8, 5, 4, 0),
    structure(-5, -9, 4, 4, 1),
    structure(10.5, -8, 5, 4, 2),
    structure(-9, 8, 4, 4, 2),
    structure(-13, 6, 2, 3, 0),
    structure(-11.5, 10.5, 3, 1, 1),
    structure(7, 8, 4, 4, 0),
    structure(12, 4.5, 2, 5, 1),
  ],
  europe: () => [
    structure(-11, -7, 4, 4, 1),
    structure(-5.5, -9, 3, 4, 2),
    structure(10.5, -7, 5, 4, 0),
    structure(-10, 8, 6, 4, 2),
    structure(8.5, 8, 5, 4, 1),
    structure(12, 3.5, 2, 3, 0),
  ],
  canada: () => [
    structure(-10, -8, 6, 4, 1),
    structure(10, -8, 6, 4, 2),
    structure(-10, 8, 4, 6, 0),
    structure(10.5, 5.5, 5, 3, 0),
  ],
};

// The familiar fountain is the center of a connected 3 by 3 street network.
// Parks, depot frontage and housing leave different ways around each block.
function outerBlocks(): Building[] {
  return [
    structure(-27, -16.5, 5, 3, 0),
    structure(-24, -10, 4, 3, 1),
    structure(-27.5, 4.5, 5, 3, 2),
    structure(-26.5, 11, 6, 3, 0),
    structure(-25, 19.5, 7, 4, 1),
    structure(-12.5, 19, 5, 3, 2),
    structure(-6.5, 19.5, 4, 4, 0),
    structure(8.5, 20, 6, 4, 1),
    structure(23, 19, 4, 3, 1),
    structure(28, 19.5, 4, 4, 0),
    structure(26.5, 9.5, 7, 4, 2),
    structure(27, 4, 5, 3, 0),
    structure(27.5, -17.5, 6, 4, 1),
    structure(27, -8, 7, 4, 3),
    structure(12.5, -19, 6, 4, 2),
    structure(5.5, -19.5, 4, 3, 0),
    structure(-8.5, -19, 5, 4, 0),
    structure(-14, -19.5, 3, 3, 1),
  ];
}

export function previewRoad(at: Point) {
  const x = Math.abs(at.x);
  const z = Math.abs(at.z);
  const streetX = x < 9 ? 0 : Math.sign(at.x) * 18;
  const streetZ = z < 7 ? 0 : Math.sign(at.z) * 14;
  return {
    streetX,
    streetZ,
    alongZ: Math.abs(at.x - streetX) < 1,
    alongX: Math.abs(at.z - streetZ) < 1,
  };
}

const names = {
  croatia: ['Marina Flats', 'Old Post House', 'Market Square'],
  europe: ['Co-op Housing', 'Tram Depot', 'Union Square'],
  canada: ['Northbank Co-op', 'Maple Court', 'Library Commons'],
};

export const streetWidths = {
  croatia: { avenue: 1, cross: 1 },
  europe: { avenue: 2, cross: 2 },
  canada: { avenue: 3, cross: 3 },
};

function snowbank({ x, z }: Point) {
  const edge = !outsideTown({ x, z }) && Math.abs(x) >= 13.5 && Math.abs(z) >= 5.5;
  const drift = Math.abs(x) >= 3.5 && Math.abs(x) <= 5.5 && z === -8.5;
  return edge || drift;
}

function constructionYard({ x, z }: Point) {
  return x >= 5 && x < 15 && z >= 7 && z < (expandedDistrict ? 13 : 12);
}

function groundAt(district: District, at: Point, square: Objective): Ground {
  const x = Math.abs(at.x);
  const z = Math.abs(at.z);
  const { avenue, cross } = streetWidths[district];

  if (inside(square, at.x, at.z)) return 'paving';
  if (expandedDistrict) {
    const { alongX, alongZ } = previewRoad(at);
    if (alongX || alongZ) return 'road';
    if (
      (at.x < -21 && at.z > -22 && at.z < -17) ||
      (at.x > 20 && at.z > 3 && at.z < 12) ||
      (at.z > 16 && Math.abs(at.x) < 4)
    )
      return 'garden';
    return 'paving';
  }
  if (district === 'europe' && at.z === -0.5) return 'rail';
  if (x < avenue || z < cross) return 'road';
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
  if (shoreDistance(tile) < 0) {
    tile.solid = true;
    return tile;
  }
  if (outsideTown(tile)) {
    tile.ground = coastGround(tile);
    // The European tram sits on its siding rather than in the through street.
    if (!expandedDistrict && district === 'europe' && z === -2.5 && Math.abs(x - 16.8) < 1.35)
      tile.solid = true;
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

export function makeMap(district: District): DistrictMap {
  const buildings = blocks[district]();
  if (expandedDistrict) buildings.push(...outerBlocks());
  const [west, east, square] = names[district];
  const objectives = [
    property(expandedDistrict ? -22.5 : -6.5, expandedDistrict ? -7.5 : -3.5, west, 150, 0),
    property(expandedDistrict ? 22.5 : 6.5, expandedDistrict ? -7.5 : -3.5, east, 150, 1),
    property(0.5, 1.5, square, 170, 2, district === 'europe' ? 5 : 3),
  ];
  const tiles = Array.from({ length: SIZE }, (_, index) =>
    tileAt(index, district, buildings, objectives),
  );
  const gates = expandedDistrict
    ? [
        { x: -18.5, z: -0.5 },
        { x: 18.5, z: -0.5 },
        { x: 0.5, z: -13.5 },
        { x: 0.5, z: 13.5 },
        { x: -18.5, z: -15.5 },
        { x: 18.5, z: -15.5 },
      ]
    : [
        { x: -14.5, z: -0.5 },
        { x: 14.5, z: -0.5 },
        { x: 0.5, z: -11.5 },
        { x: 0.5, z: 11.5 },
      ];
  if (!expandedDistrict && district === 'europe') gates.push({ x: -14.5, z: 4.5 }, { x: 14.5, z: -4.5 });

  // Keep the familiar gates close to the objectives, with a second route in from each beach.
  const quay = ISLAND_RADIUS - 2.5;
  gates.push({ x: -quay, z: -0.5 }, { x: quay, z: -0.5 }, { x: 0.5, z: -quay }, { x: 0.5, z: quay });
  return {
    district,
    tiles,
    buildings,
    objectives,
    taps: [
      { x: -4.5, z: 3.5, active: true },
      { x: 5.5, z: 4.5, active: district !== 'canada' },
      ...(expandedDistrict
        ? [
            { x: -19.5, z: -4.5, active: true },
            { x: 19.5, z: -4.5, active: true },
            { x: 3.5, z: -14.5, active: true },
            { x: -2.5, z: 17.5, active: true },
          ]
        : []),
    ],
    helper: { x: -2.5, z: 5.5 },
    start: { x: 0.5, z: 5.5 },
    gates,
  };
}

export function claimConstructionYard(map: DistrictMap) {
  for (const tile of map.tiles) {
    if (tile.solid || !constructionYard(tile)) continue;
    tile.ground = 'construction';
    tile.claimed = true;
  }
}

function inside(b: Building, x: number, z: number) {
  return Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2;
}

export function frontage(b: Building, tile: Point) {
  const dx = Math.abs(tile.x - b.x);
  const dz = Math.abs(tile.z - b.z);
  return dx <= b.w / 2 + 0.5 && dz <= b.d / 2 + 0.5 && (dx <= b.w / 2 || dz <= b.d / 2);
}

export class Flow {
  readonly distance = new Int16Array(SIZE);
  readonly target = new Int8Array(SIZE);
  private readonly queue = new Int16Array(SIZE);
  private count = 0;

  clear() {
    this.distance.fill(-1);
    this.target.fill(-1);
    this.count = 0;
  }

  seed(index: number, target = 0) {
    if (this.distance[index] >= 0) return;
    this.distance[index] = 0;
    this.target[index] = target;
    this.queue[this.count++] = index;
  }

  fill(blocked: (index: number) => boolean, candidate = NO_CELL) {
    const distances = this.distance;
    for (let cursor = 0; cursor < this.count; cursor++) {
      const at = this.queue[cursor];
      const col = at % WIDTH;
      for (let side = 0; side < 4; side++) {
        if ((side === 0 && col === 0) || (side === 1 && col === WIDTH - 1)) continue;
        const next = at + OFFSETS[side];
        if (next < 0 || next >= SIZE || distances[next] >= 0 || next === candidate || blocked(next))
          continue;
        distances[next] = distances[at] + 1;
        this.target[next] = this.target[at];
        this.queue[this.count++] = next;
      }
    }
  }

  next(index: number) {
    if (this.distance[index] <= 0) return index;
    const col = index % WIDTH;
    for (let side = 0; side < 4; side++) {
      if ((side === 0 && col === 0) || (side === 1 && col === WIDTH - 1)) continue;
      const next = index + OFFSETS[side];
      if (this.distance[next] === this.distance[index] - 1) return next;
    }
    return index;
  }
}

const OFFSETS = [-1, 1, -WIDTH, WIDTH];
