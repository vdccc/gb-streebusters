import { UNITS } from './content';
import type { Game } from './game';
import type { Enemy, Point } from './model';
import { cellAt, NO_CELL } from './world';

export const DROP_COUNT = 5;
export const DROP_WARNING = 1.65;
const FACING = Array.from({ length: DROP_COUNT }, (_, i) => {
  const angle = (i / DROP_COUNT) * Math.PI * 2 - Math.PI / 2;
  return { x: 1.4 * Math.cos(angle), z: 1.4 * Math.sin(angle) };
});
const STEPS = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
] as const;
const squareDistance = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

/** Search only streets connected to the bullseye and only when a pack is scheduled or lands.
 * Tile centres are at least one unit apart, enough clearance for the small courier chassis.
 * Prefer the originally advertised tile for each bot; reroute only occupied touchdown sites. */
export function landingSites(
  game: Game,
  enemies: readonly Enemy[],
  center: Point,
  preferred?: readonly Point[],
) {
  const start = cellAt(center.x, center.z);
  if (start === NO_CELL || game.blocked(start)) return;
  const visited = new Set([start]);
  const queue = [start];
  const options = new Set<Point>();
  for (let i = 0; i < queue.length; i++) {
    const tile = game.map.tiles[queue[i]];
    if (
      game.navigation.distance[queue[i]] >= 0 &&
      squareDistance(tile, game.player) >= 0.85 ** 2 &&
      !enemies.some(
        (u) =>
          u.hp > 0 && squareDistance(tile, u) < (UNITS.courier.radius + UNITS[u.kind].radius + 0.1) ** 2,
      )
    ) {
      options.add(tile);
    }
    for (const [dx, dz] of STEPS) {
      const index = cellAt(tile.x + dx, tile.z + dz);
      if (index === NO_CELL || visited.has(index)) continue;
      visited.add(index);
      if (squareDistance(game.map.tiles[index], center) <= 4.5 ** 2 && !game.blocked(index))
        queue.push(index);
    }
  }
  if (options.size < DROP_COUNT) return;
  const result: Point[] = [];
  // Claim unchanged sites first, so one displaced bot can't steal another's advertised spot.
  if (preferred)
    for (let i = 0; i < preferred.length; i++) {
      const tile = game.map.tiles[cellAt(preferred[i].x, preferred[i].z)];
      if (options.delete(tile)) result[i] = { x: tile.x, z: tile.z };
    }
  for (let i = 0; i < DROP_COUNT; i++) {
    if (result[i]) continue;
    const target = preferred?.[i] ?? { x: center.x + FACING[i].x, z: center.z + FACING[i].z };
    let best: Point | undefined;
    let score = Infinity;
    for (const p of options) {
      const d = squareDistance(p, target);
      if (d < score) {
        best = p;
        score = d;
      }
    }
    if (!best) return;
    options.delete(best);
    result[i] = { x: best.x, z: best.z };
  }
  return result;
}
