import { MAX_ENEMIES, UNITS } from './content';
import type { Enemy } from './model';
import { DEPTH, WIDTH } from './world';

type Body = Enemy & { vx: number; vz: number; packed?: boolean };
const COLS = Math.ceil(WIDTH / 2),
  ROWS = Math.ceil(DEPTH / 2);

// Reuse a linked list per two-tile bucket; the separation pass has no per-body allocations.
export class CrowdGrid {
  private readonly head = new Int16Array(COLS * ROWS);
  private readonly next = new Int16Array(MAX_ENEMIES);
  separate(units: Body[]) {
    this.head.fill(-1);
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      u.packed = false;
      if (u.hp <= 0) continue;
      const col = Math.floor((u.x + WIDTH / 2) * 0.5);
      const row = Math.floor((u.z + DEPTH / 2) * 0.5);
      if (col < 0 || col >= COLS || row < 0 || row >= ROWS) continue;
      for (let z = Math.max(0, row - 1); z <= Math.min(ROWS - 1, row + 1); z++) {
        for (let x = Math.max(0, col - 1); x <= Math.min(COLS - 1, col + 1); x++) {
          for (let j = this.head[z * COLS + x]; j >= 0; j = this.next[j]) {
            const v = units[j];
            if ((u.kind === 'drone') !== (v.kind === 'drone')) continue;
            const r = Math.min(1.05, (UNITS[u.kind].radius + UNITS[v.kind].radius) * 0.83);
            let dx = u.x - v.x,
              dz = u.z - v.z;
            const d2 = dx * dx + dz * dz;
            // Detect a forming queue before physical contact, using the existing buckets.
            if (d2 < 4) u.packed = v.packed = true;
            if (d2 >= r * r) continue;
            const d = Math.sqrt(d2);
            if (d < 0.001) {
              dx = (u.id ^ v.id) & 1 ? 1 : -1;
              dz = 0;
            } else {
              dx /= d;
              dz /= d;
            }
            const n = Math.min(0.52, (r - d) * 1.6);
            const a = n / Math.max(1, UNITS[u.kind].mass),
              b = n / Math.max(1, UNITS[v.kind].mass);
            u.vx += dx * a;
            u.vz += dz * a;
            v.vx -= dx * b;
            v.vz -= dz * b;
          }
        }
      }
      const bucket = row * COLS + col;
      this.next[i] = this.head[bucket];
      this.head[bucket] = i;
    }
  }
}
