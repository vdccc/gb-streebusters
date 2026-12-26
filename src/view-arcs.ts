import * as T from 'three';
import { MAX_ENEMIES } from './content';
import type { Point } from './model';

const LIFE = 0.16;
const LINKS = 3 * MAX_ENEMIES + 3;

// A bright filament inside a cobalt sleeve stays legible on both asphalt and snow.
// Bake the bends into a unit ribbon; each instance spans one actual path edge.
function ribbon(fork: boolean) {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const blue = new T.Color(0x1446ca);
  const ice = new T.Color(0xc9faff);
  const offsets = [-0.1, -0.048, -0.03, 0.03, 0.048, 0.1];
  const bends = fork ? [0.46, 0.16, 0.29, 0.075, 0.19] : [0, 0.105, -0.09, 0.065, 0];

  for (const side of fork ? [-1, 1] : [1]) {
    for (let i = 0; i < bends.length; i++) {
      const t = i / (bends.length - 1);
      const y = fork ? 0.85 + (1 - t) * 0.62 : 0.24;
      const z = fork ? (t - 1) * 0.33 : t;
      for (const offset of offsets) {
        const n = positions.length / 3;
        positions.push(side * bends[i] + offset, y, z);
        const color = Math.abs(offset) <= 0.03 ? ice : blue;
        colors.push(color.r, color.g, color.b);
        if (!i || offset === offsets[0]) continue;
        const prev = n - offsets.length;
        indices.push(prev - 1, n - 1, n, prev - 1, n, prev);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
}

const insulation = new T.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  depthTest: false,
  depthWrite: false,
});

/** Head flashes have their own budget, never displacing a cabinet or nozzle link. */
export class ArcBatch {
  readonly mesh: T.InstancedMesh;
  private readonly matrix = new T.Matrix4();
  private readonly pool: { x: number; z: number; dx: number; dz: number; width: number; life: number }[];
  private cursor = 0;
  private count = 0;

  constructor(kind: 'link' | 'fork') {
    const fork = kind === 'fork';
    const capacity = fork ? MAX_ENEMIES : LINKS;
    this.pool = Array.from({ length: capacity }, () => ({
      x: 0,
      z: 0,
      dx: 0,
      dz: 0,
      width: 0,
      life: 0,
    }));
    this.mesh = new T.InstancedMesh(ribbon(fork), insulation, capacity);
    this.mesh.name = fork ? 'switchbox-forks' : 'electrical-links';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.renderOrder = 6;
  }

  add(at: Point, from?: Point) {
    const start = from ?? at;
    const dx = at.x - start.x;
    const dz = from ? at.z - from.z : 1;
    const length = Math.hypot(dx, dz);
    if (!length) return;
    const p = this.pool[this.cursor];
    p.x = start.x;
    p.z = start.z;
    p.dx = dx;
    p.dz = dz;
    p.width = Math.min(1, length * 2) / length;
    p.life = LIFE;
    this.cursor = (this.cursor + 1) % this.pool.length;
    this.count = Math.min(this.count + 1, this.pool.length);
  }

  show(dt: number, reduced: boolean) {
    if (!this.count) return;
    let n = 0;
    // Equal lifetimes keep the live slots contiguous behind the write cursor.
    let index = this.cursor;
    for (let i = 0; i < this.count; i++) {
      if (!index) index = this.pool.length;
      const p = this.pool[--index];
      p.life -= dt;
      if (p.life <= 1e-8) break;
      const w = p.width * (reduced ? 1 : 0.45 + 0.7 * (p.life / LIFE));
      this.matrix.set(p.dz * w, 0, p.dx, p.x, 0, 1, 0, 0, -p.dx * w, 0, p.dz, p.z, 0, 0, 0, 1);
      this.mesh.setMatrixAt(n++, this.matrix);
    }
    this.mesh.count = this.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.cursor = this.count = this.mesh.count = 0;
  }
}
