import type { District, Point } from './model';
import type { ExtraDistrict } from './progression';

type TerrainDistrict = District | ExtraDistrict;

/** Civic addresses stay put as the surrounding street grid grows. */
export const ISLAND_RADIUS = 26;
export const TOWN_WIDTH = 30;
export const TOWN_DEPTH = 24;

const radii: Record<TerrainDistrict, number> = {
  croatia: ISLAND_RADIUS,
  europe: 31,
  canada: 35,
  lockworks: 29,
  exchange: 32,
  spillway: 35,
};

export function districtRadius(district: TerrainDistrict = 'croatia') {
  return radii[district];
}

export function rimRadius(angle: number, district: TerrainDistrict = 'croatia') {
  return districtRadius(district) + 0.43 * Math.sin(3 * angle + 0.58) + 0.26 * Math.cos(5 * angle - 0.8);
}

export function rimDistance({ x, z }: Point, district: TerrainDistrict = 'croatia') {
  return rimRadius(Math.atan2(z, x), district) - Math.hypot(x, z);
}

export function outsideTown({ x, z }: Point) {
  return Math.abs(x) >= TOWN_WIDTH / 2 || Math.abs(z) >= TOWN_DEPTH / 2;
}

// The northern freight canal is recessed into the new rail apron, not painted
// on the street. Its two crossings align with the radial and western routes.
export function canal(at: Point) {
  if (at.z < -17 || at.z >= -14 || at.x < -15 || at.x >= 9) return;
  return Math.abs(at.x) < 2 || Math.abs(at.x + 10) < 2 ? 'bridge' : 'water';
}

export function millYard({ x, z }: Point) {
  return x >= 5 && x < 17 && z >= 12 && z < 19;
}

export function outerGround(
  at: Point,
  district: TerrainDistrict = 'croatia',
  edge = rimDistance(at, district),
) {
  const x = Math.abs(at.x);
  const z = Math.abs(at.z);
  if (district === 'europe') {
    if (canal(at) === 'water') return 'paving';
    if (at.z >= -19 && at.z < -17 && x < 15) return 'rail';
    if (at.z >= -21 && at.z < -12 && x < 15 && x >= 2) return 'paving';
  }
  if (district === 'canada' && millYard(at)) return 'paving';

  if (x < 2 || z < 2 || Math.abs(x - z) <= 3) return 'road';
  if (edge < 1.3) return 'paving';
  if (edge < 4.3) return 'road';

  // Turn diagonals onto cross streets clear of the tram siding and sawmill.
  let bend = TOWN_WIDTH / 2;
  if (district === 'europe' && at.x > 0 && at.z < 0) bend = 18;
  if (district === 'canada' && at.x > 0 && at.z > 0) bend = 17;
  if (x >= bend && x < bend + 3 && z < bend + 1) return 'road';
  if (x < bend && (at.z === -5.5 || at.z === 4.5)) return 'road';
  return 'garden';
}
