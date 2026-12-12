import { expandedDistrict } from './district-preview';
import type { District, Point } from './model';

/** Civic addresses stay put; only the outer districts gain land. */
export const ISLAND_RADIUS = expandedDistrict ? 40 : 21;
export const TOWN_WIDTH = expandedDistrict ? 64 : 30;
export const TOWN_DEPTH = expandedDistrict ? 48 : 24;

export function districtRadius(district: District) {
  if (expandedDistrict) return ISLAND_RADIUS;
  return district === 'canada' ? 28 : district === 'europe' ? 25 : ISLAND_RADIUS;
}

export function shoreRadius(angle: number, district: District = 'croatia') {
  return districtRadius(district) + 0.43 * Math.sin(3 * angle + 0.58) + 0.26 * Math.cos(5 * angle - 0.8);
}

export function shoreDistance({ x, z }: Point, district: District = 'croatia') {
  return shoreRadius(Math.atan2(z, x), district) - Math.hypot(x, z);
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

export function coastGround(at: Point, district: District) {
  const edge = shoreDistance(at, district);
  const { x, z } = at;
  if (district === 'europe') {
    if (canal(at)) return 'paving';
    if (z >= -19 && z < -17 && Math.abs(x) < 15) return 'rail';
    if (z >= -21 && z < -12 && Math.abs(x) < 15) return 'paving';
  }
  if (district === 'canada' && millYard(at)) return 'paving';
  if (Math.min(Math.abs(x), Math.abs(z)) < 2) return 'road';
  if (edge < 1.3) return 'paving';
  if (edge < 4.3) return 'road';
  const diagonal = Math.abs(Math.abs(x) - Math.abs(z)) * 0.7071;
  return diagonal < (district === 'canada' ? 2.5 : 1.5) ? 'road' : 'garden';
}
