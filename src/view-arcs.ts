import * as T from 'three';
import { MAX_ENEMIES } from './content';
import type { Point } from './model';

const LIFE = 0.16;
const LINKS = 3 * MAX_ENEMIES + 3;

// An icy near-white filament inside a soft sky-blue halo keeps lightning legible
// on dark asphalt and cyan targets without reverting to saturated royal blue.
const PALETTE = {
  link: { core: 0xeaf7ff, glow: 0xa8dcff, gain: 1 },
  fork: { core: 0xe3f4ff, glow: 0x93d2fb, gain: 0.88 },
};
const WIDTH = { link: 0.18, fork: 0.13 };

// Bake the bends into a unit ribbon; each instance spans one actual path edge.
// The shader turns the cross-section into a bright core plus a smooth halo.
function ribbon(fork: boolean) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const half = fork ? WIDTH.fork : WIDTH.link;
  const bends = fork ? [0.46, 0.16, 0.29, 0.075, 0.19] : [0, 0.105, -0.09, 0.065, 0];

  for (const side of fork ? [-1, 1] : [1]) {
    for (let i = 0; i < bends.length; i++) {
      const t = i / (bends.length - 1);
      const y = fork ? 0.85 + (1 - t) * 0.62 : 0.24;
      const z = fork ? (t - 1) * 0.33 : t;
      const base = positions.length / 3;
      for (const cross of [-1, 1]) {
        positions.push(side * bends[i] + cross * half, y, z);
        uvs.push(cross < 0 ? 0 : 1, t);
      }
      if (!i) continue;
      const a = base - 2,
        b = base - 1,
        c = base,
        d = base + 1;
      indices.push(a, b, d, a, d, c);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

function arcMaterial(kind: 'link' | 'fork') {
  const palette = PALETTE[kind];
  return new T.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: {
      coreColor: { value: new T.Color(palette.core) },
      glowColor: { value: new T.Color(palette.glow) },
      gain: { value: palette.gain },
    },
    vertexShader: `
      varying float vAcross;
      void main() {
        vAcross = uv.x;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: `
      uniform vec3 coreColor, glowColor;
      uniform float gain;
      varying float vAcross;
      void main() {
        float edge = clamp(abs(vAcross * 2. - 1.), 0., 1.);
        float core = 1. - smoothstep(.12, .36, edge);
        float halo = pow(1. - edge, 1.7);
        float alpha = clamp(core * .98 + halo * .62, 0., 1.) * gain;
        vec3 color = mix(glowColor, coreColor, smoothstep(.42, .92, core));
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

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
    this.mesh = new T.InstancedMesh(ribbon(fork), arcMaterial(kind), capacity);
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
