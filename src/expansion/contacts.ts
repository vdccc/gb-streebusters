import type { Point } from '../model';

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Cover {
  id: number;
  kind: 'car' | 'screen';
  previous: Bounds;
  current: Bounds;
}

export interface Contact {
  fraction: number;
  point: Point;
  normal: Point;
  blockerId: number;
}

// A disk sweeps a rounded rectangle, not the larger square at each corner.
// First intersect the supporting slabs. If their entry lies beyond both
// faces, only the adjacent corner arc can be the first contact.
function fraction(
  x: number,
  z: number,
  dx: number,
  dz: number,
  r: number,
  cover: Cover,
  motion: number,
) {
  const b = motion ? cover.previous : cover.current;
  const vx = dx - motion * (cover.current.minX - b.minX);
  const vz = dz - motion * (cover.current.minZ - b.minZ);
  const left = b.minX - x,
    right = b.maxX - x;
  const top = b.minZ - z,
    bottom = b.maxZ - z;
  if (!vx && (left > r || right < -r)) return Infinity;
  if (!vz && (top > r || bottom < -r)) return Infinity;

  const tx = vx ? (vx > 0 ? left - r : right + r) / vx : -Infinity;
  const tz = vz ? (vz > 0 ? top - r : bottom + r) / vz : -Infinity;
  const t = Math.max(0, tx, tz);
  if (t > 1) return Infinity;
  const px = vx * t,
    pz = vz * t;
  if (px < left - r - 1e-12 || px > right + r + 1e-12) return Infinity;
  if (pz < top - r - 1e-12 || pz > bottom + r + 1e-12) return Infinity;
  if (!r) return t;

  const cx = Math.max(left, Math.min(right, px));
  const cz = Math.max(top, Math.min(bottom, pz));
  if ((px - cx) ** 2 + (pz - cz) ** 2 <= r * r + 1e-14) return t;

  const speed2 = vx * vx + vz * vz;
  const dot = cx * vx + cz * vz;
  if (dot <= speed2 * t) return Infinity;
  const square = r * r * speed2 - (cx * vz - cz * vx) ** 2;
  if (square < -1e-14 * speed2) return Infinity;
  const entry = (dot - Math.sqrt(Math.max(0, square))) / speed2;
  return entry <= 1 ? entry : Infinity;
}

function normal(point: Point, cover: Cover, t: number): Point {
  const b = cover.previous;
  const x = point.x - t * (cover.current.minX - b.minX);
  const z = point.z - t * (cover.current.minZ - b.minZ);
  const dx = x - Math.max(b.minX, Math.min(b.maxX, x));
  const dz = z - Math.max(b.minZ, Math.min(b.maxZ, z));
  const length = Math.hypot(dx, dz);
  if (length > 1e-12) return { x: dx / length, z: dz / length };

  // Point casts and initial overlaps use the nearest face, X before Z.
  const nearest = Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
  if (nearest === x - b.minX) return { x: -1, z: 0 };
  if (nearest === b.maxX - x) return { x: 1, z: 0 };
  return { x: 0, z: nearest === z - b.minZ ? -1 : 1 };
}

/** Previous/current bounds describe translation of a rigid blocker over one tick. */
export function clipSegment(
  from: Point,
  to: Point,
  radius: number,
  covers: readonly Cover[],
  motion = true,
): Contact | undefined {
  const dx = to.x - from.x,
    dz = to.z - from.z;
  let first = Infinity;
  let blocker: Cover | undefined;
  for (const cover of covers) {
    const t = fraction(from.x, from.z, dx, dz, radius, cover, +motion);
    if (t < first || (t === first && blocker && cover.id < blocker.id)) {
      first = t;
      blocker = cover;
    }
  }
  if (!blocker) return;
  const point = { x: from.x + first * dx, z: from.z + first * dz };
  return {
    fraction: first,
    point,
    normal: normal(point, blocker, motion ? first : 1),
    blockerId: blocker.id,
  };
}

/** Allocation-free ray query. A miss is distinct from contact exactly at limit.
 * For a round exhausting its range mid-tick, supply the fraction of the tick traveled. */
export function clipDistance(
  x: number,
  z: number,
  dx: number,
  dz: number,
  limit: number,
  covers: readonly Cover[],
  radius = 0,
  motion: boolean | number = false,
) {
  let first = Infinity;
  for (const cover of covers) {
    first = Math.min(first, fraction(x, z, dx * limit, dz * limit, radius, cover, +motion));
  }
  return first === Infinity ? Infinity : first * limit;
}
