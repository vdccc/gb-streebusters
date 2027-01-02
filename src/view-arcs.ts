import * as T from 'three';
import { MAX_ENEMIES } from './content';
import type { Point } from './model';

const LIFE = 0.16;
const LINKS = 3 * MAX_ENEMIES + 3;
const LINK_MAIN_ROWS = 11;
const LINK_BRANCH_ROWS = 5;
const LINK_BRANCHES = 3;
const LINK_STRANDS = 5;
const LINK_STRAND_SEGMENTS = 3;
const LINK_STRAND_ROWS = LINK_STRAND_SEGMENTS + 1;
const LINK_STRAND_START = (LINK_MAIN_ROWS + LINK_BRANCHES * LINK_BRANCH_ROWS) * 2;
const LINK_ROWS = LINK_MAIN_ROWS + LINK_BRANCHES * LINK_BRANCH_ROWS + LINK_STRANDS * LINK_STRAND_ROWS;
const LINK_VERTS = LINK_ROWS * 2;
const LINK_INDICES = 10 * 6 + LINK_BRANCHES * 4 * 6 + LINK_STRANDS * LINK_STRAND_SEGMENTS * 6;
const FORK_FILAMENTS = 4;
const FORK_SEGMENTS = 5;
const FORK_TIPS = 2;
const FORK_TIP_SEGMENTS = 2;
const FORK_TIP_ROWS = FORK_TIP_SEGMENTS + 1;
const FORK_ROWS = FORK_FILAMENTS * (FORK_SEGMENTS + 1 + FORK_TIPS * FORK_TIP_ROWS);
const FORK_VERTS = FORK_ROWS * 2;
const FORK_INDICES = FORK_FILAMENTS * (FORK_SEGMENTS * 6 + FORK_TIPS * FORK_TIP_SEGMENTS * 6);

/** Per-arc topology shared with the visual tests: every bolt has interior kink rows. */
export const ARC_LAYOUT = {
  link: {
    segments: 10,
    rows: LINK_ROWS,
    branches: LINK_BRANCHES,
    branchSegments: 4,
    strands: LINK_STRANDS,
    strandSegments: LINK_STRAND_SEGMENTS,
    strandRows: LINK_STRAND_ROWS,
    strandStart: LINK_STRAND_START,
    verts: LINK_VERTS,
    indices: LINK_INDICES,
  },
  fork: {
    segments: FORK_SEGMENTS,
    rows: FORK_ROWS,
    filaments: FORK_FILAMENTS,
    tips: FORK_TIPS,
    tipSegments: FORK_TIP_SEGMENTS,
    tipRows: FORK_TIP_ROWS,
    verts: FORK_VERTS,
    indices: FORK_INDICES,
  },
} as const;

// An icy near-white filament inside a soft sky-blue halo keeps lightning legible
// on dark asphalt and cyan targets without reverting to saturated royal blue.
const PALETTE = {
  link: { core: 0xeaf7ff, glow: 0xa8dcff, gain: 1 },
  fork: { core: 0xe3f4ff, glow: 0x93d2fb, gain: 0.88 },
};
const WIDTH = { link: 0.17, fork: 0.13 };
const JAG = { link: 0.23, fork: 0.085 };
const BASE_Y = 0.24;
const FORK_Y = 0.92;
const MATCH_LINK = 0.9;
const MATCH_FORK = 0.35;

type Slot = {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  seed: number;
  life: number;
  active: boolean;
  claimed: boolean;
};

type Buffers = {
  pos: Float32Array;
  uv: Float32Array;
  weight: Float32Array;
  seeds: Float32Array;
};

type Attributes = {
  position: T.BufferAttribute;
  uv: T.BufferAttribute;
  intensity: T.BufferAttribute;
  seed: T.BufferAttribute;
};

function hash1(seed: number, key: number) {
  const value = Math.sin(seed * 137.1 + key * 311.7 + 19.19) * 43758.5453;
  return value - Math.floor(value);
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Deterministic seed for an arc endpoint pair, stable while the arc is re-emitted. */
export function arcSeed(x0: number, z0: number, x1: number, z1: number) {
  const value = Math.sin(x0 * 12.9898 + z0 * 78.233 + x1 * 37.719 + z1 * 43.758) * 43758.5453;
  return value - Math.floor(value);
}

// Unit lateral kink for one row: alternating zigzag, slow sway, fast shimmer and
// ~16 Hz re-strikes. The envelope pins both endpoints to the original points.
function kink(seed: number, row: number, t: number, time: number, key: number) {
  const envelope = Math.sin(Math.PI * t);
  if (envelope <= 1e-6) return 0;
  const a = hash1(seed, row * 5.31 + key * 101.7 + 1.7);
  const b = hash1(seed, row * 2.73 + key * 57.3 + 8.9);
  const zig = (row & 1) === 0 ? -1 : 1;
  const speed = 9 + a * 10;
  const phase = b * Math.PI * 2;
  const breathe = 1 + 0.28 * Math.sin(time * speed * 0.55 + phase);
  const sway = Math.sin(time * speed + phase);
  const roll = Math.floor(time * 16 + seed * 5);
  const crack = hash1(seed + roll * 0.173, row * 4.9 + key * 23.1 + 3.1) * 2 - 1;
  const base = (hash1(seed, row * 9.17 + key * 43.9 + 4.2) - 0.5) * 2;
  return envelope * (zig * 0.46 * breathe + base * 0.2 + sway * 0.34 + crack * 0.22);
}

function writeRow(
  b: Buffers,
  v: number,
  cx: number,
  cy: number,
  cz: number,
  px: number,
  pz: number,
  half: number,
  along: number,
  weight: number,
  seed: number,
) {
  const p = v * 3;
  b.pos[p] = cx - px * half;
  b.pos[p + 1] = cy;
  b.pos[p + 2] = cz - pz * half;
  b.pos[p + 3] = cx + px * half;
  b.pos[p + 4] = cy;
  b.pos[p + 5] = cz + pz * half;
  const u = v * 2;
  b.uv[u] = 0;
  b.uv[u + 1] = along;
  b.uv[u + 2] = 1;
  b.uv[u + 3] = along;
  b.weight[v] = weight;
  b.weight[v + 1] = weight;
  b.seeds[v] = seed;
  b.seeds[v + 1] = seed;
}

// One short tapered tendril rooted at a bolt or filament tip. The root row stays
// pinned at (rx, ry, rz); sway, crackle re-strikes and zigzag grow toward the tip,
// so the little fork fans out and flickers while its anchor holds still.
function writeTerminal(
  b: Buffers,
  v: number,
  rx: number,
  ry: number,
  rz: number,
  dirX: number,
  dirZ: number,
  len: number,
  lift: number,
  half: number,
  steps: number,
  weight: number,
  seed: number,
  f: number,
  time: number,
  reduced: boolean,
) {
  const px = dirZ;
  const pz = -dirX;
  const calmer = reduced ? 0.55 : 1;
  const roll = Math.floor(time * 14 + seed * 7);
  const sway = Math.sin(time * (6.4 + f * 1.7) + seed * 13.1 + f * 2.1) * 0.24 * calmer;
  const crack = (hash1(seed + roll * 0.173, 41 + f * 7.3) - 0.5) * 0.5 * calmer;
  const zigAmp = (reduced ? 0.025 : 0.05) * Math.min(1, len * 4);
  for (let j = 0; j <= steps; j++) {
    const s = j / steps;
    const side = len * s * (sway + crack) + ((j & 1) === 0 ? -1 : 1) * zigAmp * s;
    const cx = rx + dirX * len * s + px * side;
    const cz = rz + dirZ * len * s + pz * side;
    const cy = ry + lift * s + Math.sin(time * (5 + f) + seed * 9 + s * 4) * 0.016 * s * calmer;
    const w = half * (1 - 0.78 * s);
    writeRow(b, v + j * 2, cx, cy, cz, px, pz, w, s, weight * (0.88 - 0.42 * s), seed);
  }
}

function writeLink(
  b: Buffers,
  base: number,
  slot: Slot,
  time: number,
  reduced: boolean,
  rowLat: Float32Array,
  rowLift: Float32Array,
) {
  const { x0, z0, x1, z1, seed } = slot;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 1e-5) return;
  const tx = dx / len;
  const tz = dz / len;
  const px = tz;
  const pz = -tx;
  const scale = Math.min(1, len * 2);
  const grow = Math.min(1.8, 0.75 + len * 0.12);
  const amp = JAG.link * scale * grow * (reduced ? 0.58 : 1);
  const half = WIDTH.link * scale;
  const fade = Math.min(1, slot.life / LIFE + 0.1);

  for (let i = 0; i < LINK_MAIN_ROWS; i++) {
    const t = i / (LINK_MAIN_ROWS - 1);
    rowLat[i] = kink(seed, i, t, time, 0) * amp;
    rowLift[i] = kink(seed, i, t, time, 1) * amp * 0.32;
    const cx = x0 + dx * t + px * rowLat[i];
    const cz = z0 + dz * t + pz * rowLat[i];
    const cy = BASE_Y + rowLift[i];
    const taper = 0.82 + 0.18 * Math.sin(t * 13 + seed * 31);
    const w = half * taper * (0.7 + 0.3 * fade);
    writeRow(b, base + i * 2, cx, cy, cz, px, pz, w, t, fade, seed);
  }

  let v = base + LINK_MAIN_ROWS * 2;
  for (let f = 0; f < LINK_BRANCHES; f++) {
    const t0 = (1.8 + f * 2.3 + hash1(seed, 40 + f) * 1.2) / 10;
    const t1 = Math.min(0.96, t0 + 0.14 + hash1(seed, 50 + f) * 0.12);
    const dir = (f % 2 ? 1 : -1) * (0.8 + hash1(seed, 60 + f) * 0.45);
    const reach = (0.14 + hash1(seed, 70 + f) * 0.12) * scale * grow;
    const lift = (0.14 + hash1(seed, 80 + f) * 0.14) * scale;
    const phase = hash1(seed, 90 + f) * Math.PI * 2;
    const wave = 0.5 + 0.5 * Math.sin(time * (5 + hash1(seed, 95 + f) * 4) + phase);
    const gate = reduced ? 0.7 + 0.3 * wave : 0.05 + 0.95 * smoothstep(0.12, 0.5, wave);

    for (let j = 0; j < LINK_BRANCH_ROWS; j++) {
      const s = j / 4;
      const t = t0 + (t1 - t0) * s;
      const row = Math.min(9, Math.floor(t * 10));
      const frac = t * 10 - row;
      const mainLat = rowLat[row] + (rowLat[row + 1] - rowLat[row]) * frac;
      const mainLift = rowLift[row] + (rowLift[row + 1] - rowLift[row]) * frac;
      const wiggle = Math.sin(time * (11 + f * 2.3) + s * 6 + phase) * 0.03 * scale * grow * s;
      const zig = ((j & 1) === 0 ? -1 : 1) * 0.035 * scale * grow * s;
      const extra = dir * reach * s ** 1.15 + wiggle + zig;
      const cx = x0 + dx * t + px * (mainLat + extra);
      const cz = z0 + dz * t + pz * (mainLat + extra);
      const cy = BASE_Y + mainLift + s * lift;
      const w = half * 0.6 * (1 - 0.75 * s);
      writeRow(b, v + j * 2, cx, cy, cz, px, pz, w, t, fade * gate * (0.82 - 0.5 * s), seed);
    }
    v += LINK_BRANCH_ROWS * 2;
  }

  const tipScale = Math.min(1, scale * grow);
  const strandHalf = half * 0.55;
  for (let f = 0; f < LINK_STRANDS; f++) {
    const spread = (f / (LINK_STRANDS - 1) - 0.5) * 2.2;
    const angle =
      spread +
      (hash1(seed, 280 + f) - 0.5) * 0.28 +
      Math.sin(time * (3.6 + f * 0.8) + seed * 17 + f * 1.9) * (reduced ? 0.06 : 0.14);
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const dirX = tx * ca + px * sa;
    const dirZ = tz * ca + pz * sa;
    const phase = hash1(seed, 315 + f) * Math.PI * 2;
    const wave = 0.5 + 0.5 * Math.sin(time * (5 + hash1(seed, 316 + f) * 5) + phase);
    const gate = reduced ? 0.78 + 0.22 * wave : 0.45 + 0.55 * smoothstep(0.08, 0.45, wave);
    const pulse = 1 + (reduced ? 0.07 : 0.12) * Math.sin(time * (4.6 + f * 1.3) + phase);
    const len = (0.28 + hash1(seed, 300 + f) * 0.28) * tipScale * pulse;
    const lift = 0.03 + hash1(seed, 310 + f) * 0.1;
    writeTerminal(
      b,
      v,
      x1,
      BASE_Y,
      z1,
      dirX,
      dirZ,
      len,
      lift,
      strandHalf,
      LINK_STRAND_SEGMENTS,
      fade * gate,
      seed,
      100 + f,
      time,
      reduced,
    );
    v += LINK_STRAND_ROWS * 2;
  }
}

function writeFork(b: Buffers, base: number, slot: Slot, time: number, reduced: boolean) {
  const { seed, x0, z0 } = slot;
  const amp = JAG.fork * (reduced ? 0.58 : 1);
  const fade = Math.min(1, slot.life / LIFE + 0.1);
  let v = base;

  for (let f = 0; f < FORK_FILAMENTS; f++) {
    const angle = f * (Math.PI / 2) + hash1(seed, 100 + f) * 1.5 + Math.sin(time * 2.3 + f) * 0.12;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const px = -sa;
    const pz = ca;
    const reach = 0.3 + hash1(seed, 110 + f) * 0.24;
    const lift = 0.26 + hash1(seed, 120 + f) * 0.3;
    const phase = hash1(seed, 130 + f) * Math.PI * 2;
    const wave = 0.5 + 0.5 * Math.sin(time * (6 + hash1(seed, 140 + f) * 5) + phase);
    const gate = reduced ? 0.75 + 0.25 * wave : 0.12 + 0.88 * smoothstep(0.12, 0.5, wave);

    for (let j = 0; j <= FORK_SEGMENTS; j++) {
      const s = j / FORK_SEGMENTS;
      const key = f * 17 + 2;
      const side = kink(seed, j * 2 + f * 9, s, time, key) * amp;
      const rise = kink(seed, j * 2 + f * 9, s, time, key + 3) * amp * 0.55;
      const radius = s * reach;
      const cx = x0 + ca * radius + px * side;
      const cz = z0 + sa * radius + pz * side;
      const cy = FORK_Y + s * lift + rise;
      const w = WIDTH.fork * 0.62 * (1 - 0.78 * s);
      writeRow(b, v + j * 2, cx, cy, cz, px, pz, w, s, fade * gate * (0.92 - 0.52 * s), seed);
    }
    v += (FORK_SEGMENTS + 1) * 2;

    const tipX = x0 + ca * reach;
    const tipZ = z0 + sa * reach;
    const tipY = FORK_Y + lift;
    for (let t = 0; t < FORK_TIPS; t++) {
      const tipAngle =
        angle +
        (t === 0 ? -1 : 1) * (0.45 + hash1(seed, 150 + f * 3 + t) * 0.35) +
        Math.sin(time * (4.2 + f + t) + seed * 21 + f) * (reduced ? 0.07 : 0.16);
      const tPhase = hash1(seed, 160 + f * 3 + t) * Math.PI * 2;
      const tWave = 0.5 + 0.5 * Math.sin(time * (5.5 + f + t) + tPhase);
      const tGate = reduced ? 0.74 + 0.26 * tWave : 0.3 + 0.7 * smoothstep(0.1, 0.5, tWave);
      const tPulse = 1 + (reduced ? 0.08 : 0.15) * Math.sin(time * (4.5 + f + t) + tPhase);
      const tLen = (0.16 + hash1(seed, 170 + f * 3 + t) * 0.16) * tPulse;
      const tLift = 0.02 + hash1(seed, 180 + f * 3 + t) * 0.08;
      writeTerminal(
        b,
        v,
        tipX,
        tipY,
        tipZ,
        Math.cos(tipAngle),
        Math.sin(tipAngle),
        tLen,
        tLift,
        WIDTH.fork * 0.5,
        FORK_TIP_SEGMENTS,
        fade * gate * tGate,
        seed,
        200 + f * 3 + t,
        time,
        reduced,
      );
      v += FORK_TIP_ROWS * 2;
    }
  }
}

function quadStrip(indices: Uint32Array, at: number, start: number, segments: number) {
  for (let i = 0; i < segments; i++) {
    const a = start + i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices[at++] = a;
    indices[at++] = b;
    indices[at++] = d;
    indices[at++] = a;
    indices[at++] = d;
    indices[at++] = c;
  }
}

function buildIndices(fork: boolean, capacity: number) {
  const layout = fork ? ARC_LAYOUT.fork : ARC_LAYOUT.link;
  const indices = new Uint32Array(capacity * layout.indices);
  const branchStride = (4 + 1) * 2;
  const forkFilament = (FORK_SEGMENTS + 1) * 2;
  const forkTip = FORK_TIP_ROWS * 2;
  const forkStride = forkFilament + FORK_TIPS * forkTip;
  for (let c = 0; c < capacity; c++) {
    const v = c * layout.verts;
    let at = c * layout.indices;
    if (fork) {
      for (let f = 0; f < FORK_FILAMENTS; f++) {
        const start = v + f * forkStride;
        quadStrip(indices, at, start, FORK_SEGMENTS);
        at += FORK_SEGMENTS * 6;
        for (let t = 0; t < FORK_TIPS; t++) {
          quadStrip(indices, at, start + forkFilament + t * forkTip, FORK_TIP_SEGMENTS);
          at += FORK_TIP_SEGMENTS * 6;
        }
      }
    } else {
      quadStrip(indices, at, v, 10);
      at += 10 * 6;
      for (let f = 0; f < LINK_BRANCHES; f++) {
        quadStrip(indices, at, v + LINK_MAIN_ROWS * 2 + f * branchStride, 4);
        at += 4 * 6;
      }
      for (let f = 0; f < LINK_STRANDS; f++) {
        quadStrip(indices, at, v + LINK_STRAND_START + f * LINK_STRAND_ROWS * 2, LINK_STRAND_SEGMENTS);
        at += LINK_STRAND_SEGMENTS * 6;
      }
    }
  }
  return indices;
}

function arcGeometry(fork: boolean, capacity: number) {
  const layout = fork ? ARC_LAYOUT.fork : ARC_LAYOUT.link;
  const verts = capacity * layout.verts;
  const position = new T.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(T.DynamicDrawUsage);
  const uv = new T.BufferAttribute(new Float32Array(verts * 2), 2).setUsage(T.DynamicDrawUsage);
  const intensity = new T.BufferAttribute(new Float32Array(verts), 1).setUsage(T.DynamicDrawUsage);
  const seed = new T.BufferAttribute(new Float32Array(verts), 1).setUsage(T.DynamicDrawUsage);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('intensity', intensity);
  geometry.setAttribute('seed', seed);
  geometry.setIndex(new T.BufferAttribute(buildIndices(fork, capacity), 1));
  geometry.setDrawRange(0, 0);
  const attributes: Attributes = { position, uv, intensity, seed };
  const buffers: Buffers = {
    pos: position.array as Float32Array,
    uv: uv.array as Float32Array,
    weight: intensity.array as Float32Array,
    seeds: seed.array as Float32Array,
  };
  return { geometry, buffers, attributes };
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
      uTime: { value: 0 },
      uFlicker: { value: 1 },
    },
    vertexShader: `
      attribute float intensity;
      attribute float seed;
      varying float vAcross;
      varying float vAlong;
      varying float vIntensity;
      varying float vSeed;
      void main() {
        vAcross = uv.x;
        vAlong = uv.y;
        vIntensity = intensity;
        vSeed = seed;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform vec3 coreColor, glowColor;
      uniform float gain, uTime, uFlicker;
      varying float vAcross;
      varying float vAlong;
      varying float vIntensity;
      varying float vSeed;
      void main() {
        float edge = clamp(abs(vAcross * 2. - 1.), 0., 1.);
        float core = 1. - smoothstep(.12, .36, edge);
        float halo = pow(1. - edge, 1.7);
        float shimmer = .5 + .5 * sin(uTime * (17. + vSeed * 9.) + vSeed * 23.);
        float flow = .5 + .5 * sin(vAlong * 10. - uTime * 13. + vSeed * 11.);
        float flicker = 1. - uFlicker * (.18 * shimmer + .16 * flow);
        float alpha = clamp(core * .98 + halo * .62, 0., 1.) * gain * vIntensity * flicker;
        vec3 color = mix(glowColor, coreColor, smoothstep(.42, .92, core));
        gl_FragColor = vec4(color, clamp(alpha, 0., 1.));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Head flashes have their own budget, never displacing a cabinet or nozzle link. */
export class ArcBatch {
  readonly mesh: T.Mesh;
  readonly capacity: number;
  private readonly fork: boolean;
  private readonly layout: (typeof ARC_LAYOUT)['link'] | (typeof ARC_LAYOUT)['fork'];
  private readonly material: T.ShaderMaterial;
  private readonly geometry: T.BufferGeometry;
  private readonly attributes: Attributes;
  private readonly buffers: Buffers;
  private readonly rowLat = new Float32Array(LINK_MAIN_ROWS);
  private readonly rowLift = new Float32Array(LINK_MAIN_ROWS);
  private readonly pool: Slot[];
  private readonly slotCount: number;
  private cursor = 0;
  private live = 0;
  private time = 0;

  constructor(kind: 'link' | 'fork') {
    this.fork = kind === 'fork';
    this.capacity = this.fork ? MAX_ENEMIES : LINKS;
    this.slotCount = this.capacity;
    this.layout = this.fork ? ARC_LAYOUT.fork : ARC_LAYOUT.link;
    this.pool = Array.from({ length: this.capacity }, () => ({
      x0: 0,
      z0: 0,
      x1: 0,
      z1: 0,
      seed: 0,
      life: 0,
      active: false,
      claimed: false,
    }));
    const built = arcGeometry(this.fork, this.capacity);
    this.geometry = built.geometry;
    this.buffers = built.buffers;
    this.attributes = built.attributes;
    this.material = arcMaterial(kind);
    this.mesh = new T.Mesh(this.geometry, this.material);
    this.mesh.name = this.fork ? 'switchbox-forks' : 'electrical-links';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  get count() {
    return this.live;
  }

  add(at: Point, from?: Point) {
    let x0 = at.x;
    let z0 = at.z;
    let x1 = at.x;
    let z1 = at.z;
    if (!this.fork) {
      const start = from ?? at;
      x0 = start.x;
      z0 = start.z;
      if (Math.hypot(x1 - x0, z1 - z0) < 1e-4) return;
    }

    let match: Slot | undefined;
    let exact: Slot | undefined;
    let best = Infinity;
    const tol = this.fork ? MATCH_FORK : MATCH_LINK;
    for (let i = 0; i < this.slotCount; i++) {
      const slot = this.pool[i];
      if (!slot.active) continue;
      const d = this.fork
        ? Math.hypot(x0 - slot.x0, z0 - slot.z0)
        : Math.hypot(x0 - slot.x0, z0 - slot.z0) + Math.hypot(x1 - slot.x1, z1 - slot.z1);
      if (d < (this.fork ? 0.08 : 0.05)) exact = slot;
      if (slot.claimed) continue;
      if (d < best) {
        best = d;
        match = slot;
      }
    }
    if (match && best > tol) match = undefined;

    const fresh = !match && !exact;
    const slot = match ?? exact ?? this.takeSlot();
    if (fresh) slot.seed = arcSeed(x0, z0, x1, z1);
    if (!slot.active) this.live = Math.min(this.capacity, this.live + 1);
    slot.x0 = x0;
    slot.z0 = z0;
    slot.x1 = x1;
    slot.z1 = z1;
    slot.life = LIFE;
    slot.active = true;
    slot.claimed = true;
  }

  private takeSlot() {
    for (let i = 0; i < this.slotCount; i++) {
      const index = (this.cursor + i) % this.slotCount;
      if (!this.pool[index].active) {
        this.cursor = (index + 1) % this.slotCount;
        return this.pool[index];
      }
    }
    const slot = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.slotCount;
    return slot;
  }

  show(dt: number, reduced: boolean) {
    this.time += dt * (reduced ? 0.35 : 1);
    this.material.uniforms.uTime.value = this.time;
    this.material.uniforms.uFlicker.value = reduced ? 0.35 : 1;

    let remaining = 0;
    for (let i = 0; i < this.slotCount; i++) {
      const slot = this.pool[i];
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 1e-6) {
        slot.active = false;
        slot.claimed = false;
        continue;
      }
      remaining++;
    }

    if (!remaining) {
      this.live = 0;
      this.geometry.setDrawRange(0, 0);
      return;
    }

    let out = 0;
    for (let i = 0; i < this.slotCount; i++) {
      const slot = this.pool[i];
      if (!slot.active) continue;
      slot.claimed = false;
      const base = out * this.layout.verts;
      if (this.fork) writeFork(this.buffers, base, slot, this.time, reduced);
      else writeLink(this.buffers, base, slot, this.time, reduced, this.rowLat, this.rowLift);
      out++;
    }

    this.live = out;
    this.geometry.setDrawRange(0, out * this.layout.indices);
    const verts = out * this.layout.verts;
    this.touch(this.attributes.position, verts * 3);
    this.touch(this.attributes.uv, verts * 2);
    this.touch(this.attributes.intensity, verts);
    this.touch(this.attributes.seed, verts);
  }

  private touch(attribute: T.BufferAttribute, count: number) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count);
    attribute.needsUpdate = true;
  }

  clear() {
    for (const slot of this.pool) {
      slot.active = false;
      slot.claimed = false;
      slot.life = 0;
    }
    this.cursor = 0;
    this.live = 0;
    this.time = 0;
    this.material.uniforms.uTime.value = 0;
    this.geometry.setDrawRange(0, 0);
  }
}
