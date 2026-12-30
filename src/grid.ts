import { districtRadius } from './island';
import type { Building, Point } from './model';

// Stable flow/occupancy indices across district changes; exterior cells are solid sea.
export const WIDTH = (districtRadius('canada') + 1) * 2;
export const DEPTH = WIDTH;
const SIZE = WIDTH * DEPTH;
export const NO_CELL = -1;

export function cellAt(x: number, z: number) {
  const col = Math.floor(x + WIDTH / 2);
  const row = Math.floor(z + DEPTH / 2);
  return col < 0 || col >= WIDTH || row < 0 || row >= DEPTH ? NO_CELL : row * WIDTH + col;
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

/** Ray vs. circular hull, using normalized travel. A starting overlap enters at zero. */
export function hullEntry(
  x: number,
  z: number,
  ux: number,
  uz: number,
  radius: number,
  limit = Infinity,
) {
  if (Math.abs(x) > limit + radius || Math.abs(z) > limit + radius) return Infinity;
  const side = x * uz - z * ux;
  if (Math.abs(side) > radius) return Infinity;
  const forward = x * ux + z * uz;
  const chord = Math.sqrt(radius * radius - side * side);
  return forward + chord < 0 ? Infinity : Math.max(0, forward - chord);
}
