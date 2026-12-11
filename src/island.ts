import { expandedDistrict } from './district-preview';
import type { Point } from './model';

/** The old street grids stay centered at (0,0), including half-cell civic addresses. */
export const ISLAND_RADIUS = expandedDistrict ? 40 : 21;
export const TOWN_WIDTH = expandedDistrict ? 64 : 30;
export const TOWN_DEPTH = expandedDistrict ? 48 : 24;

export function shoreRadius(angle: number) {
  return ISLAND_RADIUS + 0.43 * Math.sin(3 * angle + 0.58) + 0.26 * Math.cos(5 * angle - 0.8);
}

export function shoreDistance({ x, z }: Point) {
  return shoreRadius(Math.atan2(z, x)) - Math.hypot(x, z);
}

export function outsideTown({ x, z }: Point) {
  return Math.abs(x) >= TOWN_WIDTH / 2 || Math.abs(z) >= TOWN_DEPTH / 2;
}

export function coastGround(at: Point) {
  const edge = shoreDistance(at);
  if (edge < 1.3) return 'paving'; // shingle strand
  if (edge < 2.8) return 'road'; // continuous promenade
  const { x, z } = at;
  const ramp = Math.min(Math.abs(x), Math.abs(z), Math.abs(Math.abs(x) - Math.abs(z)) * 0.7071);
  return ramp < 0.96 ? 'road' : 'garden';
}
