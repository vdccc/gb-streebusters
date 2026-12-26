import type { DistrictMap } from './model';
import { WIDTH } from './world';

const steps = [-WIDTH, 1, WIDTH, -1];

/** A three-edge diamond fits exactly 25 entries. Parents address queue slots, not map cells. */
export function conductingCells(
  map: DistrictMap,
  source: number,
  blocked: (index: number) => boolean,
  cells: Int16Array,
  parents: Int8Array,
  depths: Uint8Array,
  requireWet = true,
): number {
  if (!conducts(map, source, blocked, requireWet)) return 0;
  cells[0] = source;
  parents[0] = -1;
  depths[0] = 0;
  let count = 1;
  for (let head = 0; head < count && depths[head] < 3; head++) {
    const at = cells[head];
    const col = at % WIDTH;
    for (const step of steps) {
      if ((step === 1 && col === WIDTH - 1) || (step === -1 && col === 0)) continue;
      const next = at + step;
      if (!conducts(map, next, blocked, requireWet)) continue;
      let slot = 0;
      while (slot < count && cells[slot] !== next) slot++;
      if (slot !== count) continue;
      cells[count] = next;
      parents[count] = head;
      depths[count++] = depths[head] + 1;
    }
  }
  return count;
}

function conducts(map: DistrictMap, index: number, blocked: (index: number) => boolean, wet: boolean) {
  const tile = map.tiles[index];
  return tile && !tile.solid && !tile.claimed && (!wet || tile.wet >= 0.25) && !blocked(index);
}
