import * as T from 'three';
import type { Footprint } from './expansion/contracts';
import type { GameView, Point } from './model';
import { gold, water } from './view-craft';
import {
  arcGeometry,
  attachedMat,
  ballGeometry,
  columnGeometry,
  crosscutMat,
  discGeometry,
  doubleSpikeGeometry,
  FOAM_TONES,
  foamBubbleMat,
  foamShellMat,
  groundWaterMat,
  ringGeometry,
  shellGeometry,
  soapMat,
  spikeGeometry,
  spikyBallGeometry,
  streamGeometry,
  thinRingGeometry,
  torusGeometry,
  waterMat,
  waterTime,
  wheelGeometry,
} from './water-look';

type FoamKind = 'wall' | 'round' | 'cone' | 'strip' | 'diluted';
type FoamMark = Footprint & {
  foam?: FoamKind;
  cells?: readonly Point[];
  bubbles?: number;
  count?: number;
  attached?: number;
  oxygenic?: boolean;
};
type CastMark = Footprint & {
  foam?: FoamKind;
  cells?: readonly Point[];
  bubbles?: number;
  count?: number;
  attached?: number;
  oxygenic?: boolean;
  spike?: string;
  spikeId?: number;
  cone?: boolean;
  taper?: boolean;
  blob?: number;
  blobAt?: string;
  stuck?: boolean;
  ball?: string;
  mode?: string;
  age?: number;
  spin?: number;
  burst?: string;
  collapse?: boolean;
  cluster?: boolean;
  lump?: boolean;
  phase?: string;
  pull?: number;
  left?: number;
  pending?: number;
  toroid?: boolean;
  waves?: number;
  wave?: number;
  segment?: number;
  segments?: number;
  ring?: number;
  angle?: number;
  centerX?: number;
  centerZ?: number;
  returning?: boolean;
  arrival?: boolean;
  bubble?: boolean;
  bubbleId?: number;
  born?: number;
  fan?: number;
  knife?: number;
  length?: number;
  traveled?: number;
};

const foamTone = 0xc8f6ff;
const lightTone = 0xd9fbff;
const paleTone = 0xeafcff;
const deepTone = 0x2f9fcf;
const mintTone = 0x8dffe7;
const blockedTone = 0xffa25e;
const waterTone = water;

function clamp01(value: number) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function salt(seed: number) {
  let x = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function pool(name: string, geometry: T.BufferGeometry, capacity: number, material: T.Material) {
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.setColorAt(0, new T.Color(0xffffff));
  mesh.instanceColor?.setUsage(T.DynamicDrawUsage);
  mesh.visible = false;
  mesh.count = 0;
  return mesh;
}

/** No retained trails. The simulation owns every endpoint and clock, including after a swap. */
export class CastEffects {
  private readonly paths = pool('Fitting paths', streamGeometry, 512, waterMat);
  private readonly rings = pool('Fitting rings', ringGeometry, 192, waterMat);
  private readonly collapseRings = pool('Water collapse rings', thinRingGeometry, 128, waterMat);
  private readonly beads = pool('Water droplets', ballGeometry, 768, waterMat);
  private readonly spikes = pool('Water spikes', spikeGeometry, 768, waterMat);
  private readonly glaves = pool('Water glaves', doubleSpikeGeometry, 128, waterMat);
  private readonly spikyBalls = pool('Spiky balls', spikyBallGeometry, 96, waterMat);
  private readonly crosscutBalls = pool('Crosscut balls', spikyBallGeometry, 96, crosscutMat);
  private readonly crosscutSpikes = pool('Crosscut spikes', spikeGeometry, 256, crosscutMat);
  private readonly wheels = pool('Baller wheels', wheelGeometry, 32, waterMat);
  private readonly tori = pool('Water tori', torusGeometry, 128, waterMat);
  private readonly arcs = pool('Water arcs', arcGeometry, 256, waterMat);
  private readonly columns = pool('Water columns', columnGeometry, 64, waterMat);
  private readonly patches = pool('Foam patches', discGeometry, 1024, groundWaterMat);
  private readonly foamBubbles = pool('Foam bubbles', ballGeometry, 1536, foamBubbleMat);
  private readonly shells = pool('Foam bubble shells', shellGeometry, 64, foamShellMat);
  private readonly soap = pool('Soap bubbles', ballGeometry, 384, soapMat);
  private readonly attached = pool('Enemy bubbles', ballGeometry, 384, attachedMat);
  private readonly meshes = [
    this.paths,
    this.rings,
    this.collapseRings,
    this.beads,
    this.spikes,
    this.glaves,
    this.spikyBalls,
    this.crosscutBalls,
    this.crosscutSpikes,
    this.wheels,
    this.tori,
    this.arcs,
    this.columns,
    this.patches,
    this.foamBubbles,
    this.shells,
    this.soap,
    this.attached,
  ];
  private readonly pose = new T.Object3D();
  private readonly ink = new T.Color();
  private readonly quat = new T.Quaternion();
  private readonly quatB = new T.Quaternion();
  private readonly mat = new T.Matrix4();
  private readonly vecA = new T.Vector3();
  private readonly vecB = new T.Vector3();
  private readonly vecC = new T.Vector3();
  private readonly up = new T.Vector3(0, 1, 0);
  private readonly zAxis = new T.Vector3(0, 0, 1);
  private readonly wheelIds = new Int32Array(128).fill(-1);
  private readonly wheelX = new Float32Array(128);
  private readonly wheelZ = new Float32Array(128);
  private readonly wheelUx = new Float32Array(128);
  private readonly wheelUz = new Float32Array(128);
  private clock = 0;
  private reduced = false;
  private detail = 1;
  private mutator = '';
  private effects: readonly Footprint[] = [];

  constructor(group: T.Group) {
    this.patches.renderOrder = 1;
    for (const mesh of [
      this.paths,
      this.rings,
      this.collapseRings,
      this.beads,
      this.spikes,
      this.glaves,
      this.spikyBalls,
      this.crosscutBalls,
      this.crosscutSpikes,
      this.wheels,
      this.tori,
      this.arcs,
      this.columns,
    ])
      mesh.renderOrder = 2;
    this.foamBubbles.renderOrder = 3;
    this.shells.renderOrder = 4;
    this.soap.renderOrder = 4;
    this.attached.renderOrder = 4;
    group.add(...this.meshes);
  }

  clear() {
    for (const mesh of this.meshes) {
      mesh.count = 0;
      mesh.visible = false;
    }
  }

  private put(
    mesh: T.InstancedMesh,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
  ) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    this.pose.position.set(x, y, z);
    this.pose.rotation.set(0, yaw, 0);
    this.pose.scale.set(w, h, d);
    this.pose.updateMatrix();
    mesh.setMatrixAt(mesh.count, this.pose.matrix);
    mesh.setColorAt(mesh.count++, this.ink.setHex(color));
  }

  private putQ(
    mesh: T.InstancedMesh,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rotation: T.Quaternion,
  ) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    this.pose.position.set(x, y, z);
    this.pose.quaternion.copy(rotation);
    this.pose.scale.set(w, h, d);
    this.pose.updateMatrix();
    mesh.setMatrixAt(mesh.count, this.pose.matrix);
    mesh.setColorAt(mesh.count++, this.ink.setHex(color));
  }

  private orb(
    mesh: T.InstancedMesh,
    color: number,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
  ) {
    this.put(mesh, color, x, y, z, rx * 2, ry * 2, rz * 2);
  }

  private ringAt(x: number, z: number, radius: number, color: number, y = 0.14) {
    this.put(this.rings, color, x, y, z, radius * 2, radius * 2, radius * 2);
  }

  private patch(x: number, z: number, radius: number, color: number, y = 0.04) {
    this.put(this.patches, color, x, y, z, radius * 2, 1, radius * 2);
  }

  private streamLine(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    width: number,
    height: number,
    y: number,
    color: number,
  ) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const length = Math.hypot(dx, dz);
    if (length < 0.025) return;
    this.put(
      this.paths,
      color,
      (x1 + x2) / 2,
      y,
      (z1 + z2) / 2,
      width,
      height,
      length,
      Math.atan2(dx, dz),
    );
  }

  private orient(
    mesh: T.InstancedMesh,
    color: number,
    x: number,
    y: number,
    z: number,
    thick: number,
    length: number,
    dx: number,
    dy: number,
    dz: number,
  ) {
    const size = Math.hypot(dx, dy, dz);
    if (size < 1e-5) return;
    this.vecA.set(dx / size, dy / size, dz / size);
    this.quat.setFromUnitVectors(this.up, this.vecA);
    this.putQ(mesh, color, x, y, z, thick, length, thick, this.quat);
  }

  private arcBetween(
    x1: number,
    z1: number,
    y1: number,
    x2: number,
    z2: number,
    y2: number,
    width: number,
    rise: number,
    color: number,
  ) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const length = Math.hypot(dx, dz);
    if (length < 0.05) return;
    const yaw = Math.atan2(dx, dz);
    const drop = Math.max(-0.6, Math.min(0.6, (y1 - y2) / length));
    const pitch = Math.asin(drop);
    this.quat.setFromAxisAngle(this.up, yaw);
    this.quatB.setFromAxisAngle(this.vecA.set(1, 0, 0), pitch);
    this.quat.multiply(this.quatB);
    this.putQ(this.arcs, color, x1, y1, z1, width, rise, length, this.quat);
  }

  private bubbleCluster(
    cx: number,
    cz: number,
    spread: number,
    base: number,
    seed: number,
    fresh: boolean,
  ) {
    if (this.foamBubbles.count >= this.foamBubbles.instanceMatrix.count) return;
    const count = 3 + (Math.abs(seed) % 4);
    for (let i = 0; i < count; i++) {
      const h1 = salt(seed * 31 + i * 17 + 3);
      const h2 = salt(seed * 53 + i * 29 + 11);
      const h3 = salt(seed * 71 + i * 13 + 5);
      const angle = i * 2.399963 + seed * 0.63;
      const orbit = i === 0 ? 0 : spread * (0.35 + 0.55 * h1);
      const size = base * (i === 0 ? 1.18 + 0.2 * h2 : 0.62 + 0.56 * h2);
      const layer = i === 0 ? 0 : i >= 4 ? base * 0.78 : base * 0.16 * h3;
      const y = size * 0.72 + layer;
      const tone = fresh && h3 > 0.42 ? FOAM_TONES[i % 4] : FOAM_TONES[2 + (i % 4)];
      this.orb(
        this.foamBubbles,
        tone,
        cx + Math.cos(angle) * orbit,
        y,
        cz + Math.sin(angle) * orbit,
        size,
        size,
        size,
      );
    }
  }

  private foamStrip(m: FoamMark) {
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
    const thickness = Math.max(0.3, 2 * Math.max(0.12, m.radius));
    if (length < 0.05) {
      this.patch(m.x, m.z, Math.max(0.35, thickness * 0.6), deepTone);
      this.bubbleCluster(
        m.x,
        m.z,
        thickness * 0.38,
        Math.min(0.32, Math.max(0.16, thickness * 0.34)),
        m.id * 37,
        true,
      );
      return;
    }
    const ux = dx / length;
    const uz = dz / length;
    const px = -uz;
    const pz = ux;
    const spacing = Math.max(0.55, thickness * 0.62);
    const rows = Math.min(30, Math.max(1, Math.ceil(length / spacing)));
    const cols = thickness > 0.95 ? 2 : 1;
    const base = Math.min(0.32, Math.max(0.16, thickness * 0.28));
    const spread = Math.min(0.46, Math.max(0.16, thickness * 0.36));
    const washes = Math.min(32, Math.max(1, Math.ceil(length / Math.max(0.55, thickness * 0.55))));
    for (let i = 0; i < washes; i++) {
      const t = (i + 0.5) / washes;
      this.patch(m.x + dx * t, m.z + dz * t, Math.max(thickness * 0.58, 0.32), deepTone);
    }
    for (let i = 0; i < rows; i++) {
      const t = (i + 0.5) / rows;
      const fresh = Math.abs(t - 0.5) < life * 0.5;
      for (let c = 0; c < cols; c++) {
        const seed = m.id * 131 + i * 17 + c * 29;
        const jitter = (salt(seed * 3 + 7) - 0.5) * thickness * 0.22;
        const lateral = (cols === 1 ? 0 : (c === 0 ? -1 : 1) * thickness * 0.22) + jitter;
        this.bubbleCluster(
          m.x + dx * t + px * lateral,
          m.z + dz * t + pz * lateral,
          spread,
          base * (0.82 + 0.36 * salt(seed * 5 + 3)),
          seed,
          fresh,
        );
      }
    }
  }

  private foamCone(m: FoamMark) {
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
    if (length < 0.08 || m.radius <= 0.02) {
      this.patch(m.x, m.z, 0.3, deepTone);
      this.bubbleCluster(m.x, m.z, 0.18, 0.18, m.id * 53, life > 0.2);
      return;
    }
    const ux = dx / length;
    const uz = dz / length;
    const px = -uz;
    const pz = ux;
    const rows = Math.min(14, Math.max(2, Math.ceil(length / 0.62)));
    for (let i = 0; i < rows; i++) {
      const t = (i + 0.5) / rows;
      const half = m.radius * t;
      if (half < 0.06) continue;
      const cx = m.x + dx * t;
      const cz = m.z + dz * t;
      this.patch(cx, cz, Math.max(0.26, half * 1.05), deepTone);
      const cols = Math.max(1, Math.min(4, Math.ceil(half / 0.42)));
      const base = Math.min(0.32, Math.max(0.13, half * 0.33));
      for (let c = 0; c < cols; c++) {
        const lateral = cols === 1 ? 0 : -half * 0.72 + (1.44 * half * c) / (cols - 1);
        const fresh = t - 0.08 <= life;
        this.bubbleCluster(
          cx + px * lateral,
          cz + pz * lateral,
          base * 0.8,
          base,
          m.id * 173 + i * 37 + c * 11,
          fresh,
        );
      }
    }
  }

  private foamRound(m: FoamMark) {
    const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
    const radius = Math.max(0.16, m.radius);
    this.patch(m.x, m.z, radius * 1.06, deepTone);
    if (life > 0.02) this.patch(m.x, m.z, radius * Math.max(0.2, life) * 0.72, 0x3fb9e6, 0.055);
    const count = Math.min(30, Math.max(4, Math.ceil(radius * radius * 2.1)));
    const base = Math.min(0.32, Math.max(0.15, radius * 0.12));
    const spread = base * 0.9;
    for (let i = 0; i < count; i++) {
      const frac = Math.sqrt((i + 0.35) / count) * 0.84;
      const angle = i * 2.399963 + m.id * 0.9;
      this.bubbleCluster(
        m.x + Math.cos(angle) * radius * frac,
        m.z + Math.sin(angle) * radius * frac,
        spread,
        base,
        m.id * 197 + i * 43,
        frac < life,
      );
    }
  }

  private foamDiluted(m: FoamMark) {
    const cells = m.cells;
    if (!cells?.length) return;
    const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
    const time = this.reduced ? 0 : this.clock;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const wave = 0.82 + 0.08 * Math.sin(time * 4.2 + i * 0.85 + m.id * 0.7);
      this.patch(cell.x, cell.z, 0.54, i % 4 === 0 ? 0x3fb9e6 : deepTone);
      const base = Math.min(0.25, Math.max(0.1, (0.16 + 0.025 * (i % 3)) * (0.48 + 0.52 * life) * wave));
      this.bubbleCluster(
        cell.x,
        cell.z,
        base * 0.85,
        base,
        m.id * 149 + i * 31,
        i % 4 !== 0 || life > 0.4,
      );
    }
  }

  private foamBubble(m: Footprint) {
    const shell = Math.max(0.36, m.radius * 1.55);
    const time = this.reduced ? 0 : this.clock;
    const bob = Math.sin(time * 5.2 + m.id * 1.3) * 0.06;
    const pulse = 1 + Math.sin(time * 6.4 + m.id * 0.9) * 0.04;
    const radius = shell * pulse;
    const y = radius + 0.14 + bob;
    this.orb(this.shells, 0xa8ecff, m.x, y, m.z, radius, radius, radius);
    this.ringAt(m.x, m.z, radius * 0.82, waterTone, 0.13);
    this.patch(m.x, m.z, radius * 0.88, deepTone, 0.035);
    const spin = time * 1.8 + m.id * 0.7;
    const count = this.detail > 0.6 ? 6 : 4;
    for (let i = 0; i < count; i++) {
      const angle = spin + i * 2.399963;
      const orbit = radius * (i === 0 ? 0.1 : 0.2 + 0.12 * (i % 3));
      const px = m.x + Math.cos(angle) * orbit;
      const pz = m.z + Math.sin(angle) * orbit;
      const py = y + (i === 0 ? -radius * 0.08 : Math.sin(angle * 1.6 + i) * radius * 0.32);
      const size = radius * (i === 0 ? 0.38 : 0.2 + 0.06 * (i % 3));
      this.orb(this.foamBubbles, FOAM_TONES[i % FOAM_TONES.length], px, py, pz, size, size, size);
    }
    this.orb(
      this.foamBubbles,
      0xf4feff,
      m.x - radius * 0.34,
      y + radius * 0.4,
      m.z - radius * 0.3,
      radius * 0.14,
      radius * 0.1,
      radius * 0.14,
    );
  }

  private baller(m: Footprint, game: GameView) {
    const index = m.id & 127;
    let ux = 0;
    let uz = 1;
    if (this.wheelIds[index] === m.id) {
      const dx = m.x - this.wheelX[index];
      const dz = m.z - this.wheelZ[index];
      const distance = Math.hypot(dx, dz);
      if (distance > 0.001 && distance < 1.4) {
        const nx = dx / distance;
        const nz = dz / distance;
        ux = this.wheelUx[index] * 0.62 + nx * 0.38;
        uz = this.wheelUz[index] * 0.62 + nz * 0.38;
        const norm = Math.hypot(ux, uz) || 1;
        ux /= norm;
        uz /= norm;
      } else {
        ux = this.wheelUx[index];
        uz = this.wheelUz[index];
      }
    } else {
      const dx = m.x - game.player.x;
      const dz = m.z - game.player.z;
      const distance = Math.hypot(dx, dz);
      if (distance > 0.05 && distance < 3) {
        ux = dx / distance;
        uz = dz / distance;
      }
    }
    this.wheelIds[index] = m.id;
    this.wheelX[index] = m.x;
    this.wheelZ[index] = m.z;
    this.wheelUx[index] = ux;
    this.wheelUz[index] = uz;
    const radius = Math.max(0.32, m.radius);
    const ex = m.end.x - m.x;
    const ez = m.end.z - m.z;
    const spin = Math.hypot(ex, ez) > 1e-4 ? Math.atan2(ez, ex) : 0;
    const outer = radius * 1.06;
    const size = outer * 2;
    const y = outer * 0.98;
    this.mat.makeBasis(this.vecA.set(ux, 0, uz), this.vecB.set(0, 1, 0), this.vecC.set(-uz, 0, ux));
    this.quatB.setFromRotationMatrix(this.mat);
    this.quat.setFromAxisAngle(this.zAxis, -spin);
    this.quatB.multiply(this.quat);
    this.putQ(this.wheels, 0x239ad6, m.x, y, m.z, size, size, size, this.quatB);
    this.patch(m.x, m.z, outer * 0.82, deepTone);
    this.ringAt(m.x, m.z, outer * 0.78, waterTone, 0.11);
    for (let k = 0; k < 4; k++) {
      const angle = (k * Math.PI * 2) / 4 - spin;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const bead = outer * (0.16 + 0.02 * (k % 2));
      this.orb(
        this.beads,
        k % 2 ? lightTone : 0x7fe4ff,
        m.x + ux * cos * outer * 0.9,
        y + sin * outer * 0.9,
        m.z + uz * cos * outer * 0.9,
        bead,
        bead,
        bead,
      );
    }
  }

  private ballerBurst(m: Footprint) {
    const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
    const radius = Math.max(0.35, m.radius) * (0.8 + 0.35 * (1 - life));
    this.put(this.tori, 0x8fe6ff, m.x, 0.2, m.z, radius * 2, radius * 0.8, radius * 2);
    this.ringAt(m.x, m.z, radius * 1.12, foamTone, 0.13);
    const time = this.reduced ? 0 : this.clock;
    for (let k = 0; k < 5; k++) {
      const angle = (k / 5) * Math.PI * 2 + time * 1.4 + m.id;
      const orbit = radius * (0.72 + 0.14 * (k % 2));
      const size = 0.12 + 0.03 * (k % 2);
      this.orb(
        this.beads,
        k % 2 ? 0xc8f6ff : 0x7fe4ff,
        m.x + Math.cos(angle) * orbit,
        0.28 + 0.22 * Math.abs(Math.sin(angle * 1.6 + k)),
        m.z + Math.sin(angle) * orbit,
        size,
        size * 1.2,
        size,
      );
    }
  }

  private returnMain(m: Footprint) {
    const radius = Math.max(0.36, m.radius + 0.1);
    const time = this.reduced ? 0 : this.clock;
    const y = Math.max(0.32, radius * 0.62);
    this.put(this.tori, 0x49cdf4, m.x, y, m.z, radius * 2, radius * 2 * 0.9, radius * 2);
    this.patch(m.x, m.z, radius * 0.9, deepTone);
    this.ringAt(m.x, m.z, radius * 0.84, waterTone, 0.11);
    const ring = radius * 0.72;
    for (let k = 0; k < 4; k++) {
      const angle = time * 2.7 + (k * Math.PI) / 2 + m.id * 0.37;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const bob = Math.sin(time * 5.2 + k * 1.7) * 0.06 * radius;
      this.orient(
        this.spikes,
        k % 2 ? 0xa8ecff : lightTone,
        m.x + cos * ring,
        y + 0.1 * radius + bob,
        m.z + sin * ring,
        radius * 0.34,
        radius * 0.62,
        cos * 0.55,
        1,
        sin * 0.55,
      );
    }
  }

  private returnMainHit(m: Footprint) {
    const radius = Math.max(0.28, m.radius * 1.15);
    this.ringAt(m.x, m.z, radius, mintTone, 0.17);
    this.orb(this.beads, 0xc8f6ff, m.x, 0.5, m.z, 0.11, 0.13, 0.11);
  }

  private returnMainToroid(m: Footprint, mark: CastMark) {
    const ring = typeof mark.ring === 'number' && mark.ring > 0.05 ? mark.ring : 0.55;
    const cx = typeof mark.centerX === 'number' ? mark.centerX : m.x;
    const cz = typeof mark.centerZ === 'number' ? mark.centerZ : m.z;
    const segments =
      typeof mark.segments === 'number' && mark.segments >= 2 ? Math.round(mark.segments) : 8;
    const waves = typeof mark.waves === 'number' && mark.waves >= 1 ? Math.round(mark.waves) : 4;
    const segment = typeof mark.segment === 'number' ? mark.segment : 0;
    const wave = typeof mark.wave === 'number' ? mark.wave : segment % waves;
    const time = this.reduced ? 0 : this.clock;
    const y = Math.max(0.34, ring * 0.62);
    const outer = ring * 1.38;
    if (segment === 0) {
      this.put(
        this.tori,
        mark.returning ? 0x3fc2ee : 0x49cdf4,
        cx,
        y,
        cz,
        outer * 2,
        outer * 2 * 0.86,
        outer * 2,
      );
      this.patch(cx, cz, outer * 0.95, deepTone);
    }
    const stride = Math.max(1, Math.round(segments / waves));
    if (segment % stride !== 0) return;
    const radialX = m.x - cx;
    const radialZ = m.z - cz;
    const radial = Math.hypot(radialX, radialZ) || 1;
    const nx = radialX / radial;
    const nz = radialZ / radial;
    const bob = Math.sin(time * 5.2 + segment * 0.8 + m.id * 0.2) * 0.04 * ring;
    this.orient(
      this.spikes,
      wave % 2 ? 0xa8ecff : lightTone,
      m.x,
      y + 0.12 * outer + bob,
      m.z,
      outer * 0.28,
      outer * 0.54,
      nx * 0.55,
      1,
      nz * 0.55,
    );
  }

  private returnMainArrival(m: Footprint) {
    const radius = Math.max(0.4, m.radius * 1.6);
    this.ringAt(m.x, m.z, radius, foamTone, 0.14);
    this.ringAt(m.x, m.z, radius * 0.55, waterTone, 0.17);
    this.patch(m.x, m.z, radius * 0.75, deepTone, 0.035);
    this.orb(this.beads, 0x8fe6ff, m.x, 0.46, m.z, 0.18, 0.2, 0.18);
  }

  private glave(m: Footprint) {
    const mark = m as CastMark;
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    const yaw = length > 1e-4 ? Math.atan2(dx, dz) : 0;
    const phase = typeof mark.knife === 'number' ? mark.knife : m.id;
    const spin = this.reduced ? 0 : this.clock * 10 + phase * 1.7;
    const angle = yaw + spin;
    const dirx = Math.sin(angle);
    const dirz = Math.cos(angle);
    this.orient(
      this.glaves,
      0x7fe4ff,
      m.x + dx * 0.5,
      0.56,
      m.z + dz * 0.5,
      Math.max(0.28, m.radius * 2.4),
      Math.max(0.95, length * 2),
      dirx,
      0,
      dirz,
    );
  }

  private hydrogenic(m: Footprint, game: GameView) {
    const mark = m as CastMark;
    if (m.target !== undefined) {
      this.attachedBubbles(mark, game);
      return;
    }
    if (m.duration <= 1) {
      if (mark.bubble) this.soapSingle(mark);
      else this.soapCloud(m);
    } else this.soapBurst(m);
  }

  private soapSingle(mark: CastMark) {
    const radius = Math.max(0.17, mark.radius * 1.15) * (0.9 + 0.08 * ((mark.fan ?? 0) % 3));
    const time = this.reduced ? 0 : this.clock;
    const id = mark.bubbleId ?? mark.id;
    const bob = Math.sin(time * 4.2 + id * 1.7) * 0.05;
    const lift = ((mark.fan ?? 0) % 3) * 0.07;
    const y = 0.5 + radius * 0.45 + bob + lift;
    const color = mark.oxygenic ? 0xa6f2e2 : 0xa9ecff;
    this.orb(this.soap, color, mark.x, y, mark.z, radius, radius * 1.04, radius);
  }

  private soapCloud(m: Footprint) {
    const radius = Math.max(0.32, m.radius * 0.75);
    const time = this.reduced ? 0 : this.clock;
    const bob = Math.sin(time * 4.4 + m.id * 1.1) * 0.07;
    const y = 0.58 + radius * 0.45 + bob;
    this.orb(this.soap, 0xa9ecff, m.x, y, m.z, radius, radius, radius);
    this.ringAt(m.x, m.z, radius * 0.8, 0x9fe8ff, 0.12);
    for (let k = 0; k < 3; k++) {
      const angle = time * (k % 2 ? 1.3 : -1.1) + k * 2.2 + m.id * 0.6;
      const orbit = radius * (0.72 + 0.14 * (k % 2));
      const size = radius * (0.3 + 0.1 * k);
      this.orb(
        this.soap,
        k === 0 ? lightTone : k === 1 ? 0x8fe6ff : 0x7fdcff,
        m.x + Math.cos(angle) * orbit,
        y + 0.16 * Math.sin(time * 3.1 + k * 1.4) + 0.08 * (k % 2),
        m.z + Math.sin(angle) * orbit,
        size,
        size,
        size,
      );
    }
  }

  private soapBurst(m: Footprint) {
    const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
    const radius = Math.max(0.5, m.radius) * (0.6 + 0.4 * (1 - life));
    this.patch(m.x, m.z, radius * 0.92, deepTone);
    this.ringAt(m.x, m.z, radius, 0x8fe6ff, 0.16);
    this.ringAt(m.x, m.z, radius * 0.62, foamTone, 0.2);
    const time = this.reduced ? 0 : this.clock;
    for (let k = 0; k < 6; k++) {
      const angle = k * 2.399963 + time * 0.9 + m.id * 0.5;
      const orbit = radius * (0.42 + 0.42 * salt(k * 13 + m.id));
      const size = 0.16 + 0.16 * salt(k * 17 + m.id * 3);
      this.orb(
        this.soap,
        k % 2 ? 0xa9ecff : 0xc8f6ff,
        m.x + Math.cos(angle) * orbit,
        0.34 + 0.42 * salt(k * 19 + m.id),
        m.z + Math.sin(angle) * orbit,
        size,
        size,
        size,
      );
    }
  }

  private attachedBubbles(m: CastMark, game: GameView) {
    let hull = Math.max(0.3, Math.min(1.4, m.radius > 0.01 ? m.radius : 0.45));
    const targetId = m.target!;
    for (let i = 0; i < game.enemies.length; i++) {
      const enemy = game.enemies[i];
      if (enemy.id !== targetId) continue;
      const rule = game.rules?.enemy[enemy.kind]?.radius;
      if (typeof rule === 'number' && rule > 0.1) hull = rule;
      break;
    }
    const raw =
      typeof m.bubbles === 'number'
        ? m.bubbles
        : typeof m.attached === 'number'
          ? m.attached
          : typeof m.count === 'number'
            ? m.count
            : undefined;
    const balls = raw === undefined ? 3 : raw <= 1 ? 1 : Math.min(5, Math.max(1, Math.ceil(raw / 2.5)));
    const time = this.reduced ? 0 : this.clock;
    const baseY = 0.42 + hull * 0.68;
    for (let j = 0; j < balls; j++) {
      const angle = j * 2.399963 + targetId * 0.37 + m.id * 0.11 + time * (j % 2 ? 1.25 : -1.05);
      const orbit = hull * 0.8 + 0.07 + (j % 2) * 0.05;
      const size = 0.115 + 0.024 * (j % 3);
      this.orb(
        this.attached,
        m.oxygenic
          ? j % 3 === 0
            ? 0x9ff2e4
            : j % 3 === 1
              ? 0x6fe6cf
              : 0x45d6c0
          : j % 3 === 0
            ? 0x8fe8ff
            : j % 3 === 1
              ? 0x5ed5fa
              : 0x36bef2,
        m.x + Math.cos(angle) * orbit,
        baseY + (j % 3) * 0.14 + Math.sin(time * 3 + j) * 0.03,
        m.z + Math.sin(angle) * orbit,
        size,
        size,
        size,
      );
    }
  }

  private crosscutBall(m: Footprint) {
    const mark = m as CastMark;
    if (mark.stuck || mark.spike === 'sticky') {
      const blob = Math.max(0.14, (mark.blob ?? 0.2) * 0.85);
      this.orb(this.beads, 0x5ed8fa, m.x, 0.55, m.z, blob, blob * 1.15, blob);
      this.orb(
        this.beads,
        0xc8f6ff,
        m.x - blob * 0.28,
        0.55 + blob * 0.55,
        m.z - blob * 0.22,
        blob * 0.3,
        blob * 0.24,
        blob * 0.3,
      );
      return;
    }
    const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
    const base = mark.mode !== 'blackhole' && mark.burst !== 'hedge' && mark.spike !== 'hedge';
    const visual =
      Math.max(base ? 0.4 : 0.28, m.radius * (base ? 1.8 : 1.38)) *
      (m.duration > 1 ? 0.85 + 0.15 * life : 1);
    const y = Math.max(0.48, visual * 0.95);
    const yaw = this.reduced
      ? (mark.spin ?? m.id * 0.7)
      : mark.spin !== undefined
        ? mark.spin
        : this.clock * 1.4 + m.id * 0.7;
    this.put(
      base ? this.crosscutBalls : this.spikyBalls,
      base ? 0x1786e4 : mark.mode === 'blackhole' ? 0x3fc2ee : 0x4cd5fa,
      m.x,
      y,
      m.z,
      visual * 2,
      visual * 2,
      visual * 2,
      yaw,
    );
    if (m.duration > 1 || mark.burst === 'hedge') {
      this.ringAt(m.x, m.z, visual * 1.1, base ? 0x63d6ff : foamTone, 0.14);
      this.patch(m.x, m.z, visual * 0.9, base ? 0x146fa8 : deepTone);
    }
  }

  private collapseField(m: Footprint, mark: CastMark) {
    const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
    const visible = m.radius * (0.2 + 0.8 * life);
    const time = this.reduced ? 0 : this.clock;
    const blob = Math.max(0.15, (mark.blob ?? 0.2) * 1.05);
    this.patch(m.x, m.z, visible * 0.95, deepTone, 0.035);
    this.put(this.collapseRings, 0x4cd5fa, m.x, 0.15, m.z, visible * 2, visible * 2, visible * 2);
    this.put(this.collapseRings, 0x7fe4ff, m.x, 0.18, m.z, visible * 1.1, visible * 1.1, visible * 1.1);
    for (let k = 0; k < 10; k++) {
      const angle = k * 2.399963 + time * 0.8 + m.id * 0.5;
      const orbit = visible * (0.14 + 0.52 * salt(k * 7 + m.id));
      const size = blob * (0.65 + 0.7 * salt(k * 11 + m.id * 5));
      this.orb(
        this.beads,
        k % 3 === 0 ? 0x7fe4ff : k % 3 === 1 ? waterTone : 0x3fc2ee,
        m.x + Math.cos(angle) * orbit,
        0.2 + 0.26 * salt(k * 13 + m.id * 3),
        m.z + Math.sin(angle) * orbit,
        size,
        size,
        size,
      );
    }
    for (let k = 0; k < 5; k++) {
      const angle = k * 1.256637 + m.id;
      const orbit = visible * (0.04 + 0.08 * (k % 2));
      const size = blob * (0.78 + 0.34 * salt(k * 17 + m.id));
      this.orb(
        this.beads,
        k % 2 ? 0x6fdcf8 : 0x8fe6ff,
        m.x + Math.cos(angle) * orbit,
        0.28 + 0.09 * (k % 3),
        m.z + Math.sin(angle) * orbit,
        size,
        size,
        size,
      );
    }
  }

  private crosscutRing(m: Footprint) {
    const mark = m as CastMark;
    if (m.target !== undefined) {
      const tone = mark.spike === 'sticky' ? 0x8fe6ff : mark.spike === 'hedge' ? foamTone : 0x49c4ff;
      this.ringAt(m.x, m.z, Math.max(0.3, m.radius * 1.2), tone, 0.18);
      return;
    }
    if (mark.collapse) {
      if (m.duration > 1) this.collapseField(m, mark);
      return;
    }
    if (m.radius > 1.2) {
      if (m.duration > 1) {
        this.collapseField(m, mark);
        return;
      }
      this.ringAt(m.x, m.z, Math.max(0.25, m.radius), 0x8fe6ff, 0.16);
      return;
    }
    this.ringAt(m.x, m.z, Math.max(0.26, m.radius), foamTone, 0.18);
  }

  private crosscutSpike(m: Footprint) {
    const mark = m as CastMark;
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const line = Math.hypot(dx, dz);
    const sticky = mark.spike === 'sticky' || mark.blobAt === 'end' || m.duration >= 8;
    if (line < 1e-5 && !sticky) return;
    const ux = line > 1e-5 ? dx / line : 0;
    const uz = line > 1e-5 ? dz / line : 1;
    const visual = typeof mark.length === 'number' && mark.length > 0 ? mark.length : line;
    const traveled = typeof mark.traveled === 'number' ? mark.traveled : undefined;
    const length = traveled !== undefined ? Math.min(visual, Math.max(0.02, traveled)) : line;
    if (length >= 0.03) {
      const base = !sticky && mark.spike !== 'hedge';
      const thickness = sticky
        ? Math.max(0.1, m.radius * 1.3)
        : base
          ? Math.max(0.17, m.radius * 1.7)
          : Math.max(0.11, m.radius * 1.15);
      const cx = m.end.x - ux * length * 0.5;
      const cz = m.end.z - uz * length * 0.5;
      this.orient(
        base ? this.crosscutSpikes : this.spikes,
        base ? 0x147cdc : sticky ? 0x66d9fa : 0x4cd5fa,
        cx,
        0.52,
        cz,
        thickness,
        length,
        ux,
        0,
        uz,
      );
    }
    if (sticky) {
      const blob = Math.max(0.12, (mark.blob ?? 0.2) * 0.85);
      this.orb(this.beads, 0xc8f6ff, m.end.x, 0.52, m.end.z, blob, blob * 1.1, blob);
    }
  }

  private ridgeFront(m: Footprint) {
    const r = Math.max(0.28, m.radius);
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    const dirx = length > 0.02 ? dx / length : 0;
    const dirz = length > 0.02 ? dz / length : 1;
    this.patch(m.x, m.z, r * 1.35, deepTone);
    this.ringAt(m.x, m.z, r * 1.5, waterTone, 0.15);
    this.orb(this.beads, 0x4cd5fa, m.x, 0.35, m.z, r * 1.15, r * 0.85, r * 1.15);
    this.orb(
      this.beads,
      0x7fe4ff,
      m.x + dirx * r * 0.4,
      0.52,
      m.z + dirz * r * 0.4,
      r * 0.6,
      r * 0.5,
      r * 0.6,
    );
    for (let k = 0; k < 3; k++) {
      const angle = k * 2.094 + m.id * 0.6;
      const size = 0.11 + 0.03 * (k % 2);
      this.orb(
        this.foamBubbles,
        k % 2 ? foamTone : lightTone,
        m.x + Math.cos(angle) * r * 0.72,
        0.44 + 0.08 * (k % 2),
        m.z + Math.sin(angle) * r * 0.72,
        size,
        size,
        size,
      );
    }
  }

  private ridgeStrip(m: Footprint) {
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.05) return;
    const ux = dx / length;
    const uz = dz / length;
    this.streamLine(m.x, m.z, m.end.x, m.end.z, 0.48, 0.14, 0.1, 0x2eb6e8);
    const humps = Math.min(8, Math.max(2, Math.ceil(length / 0.5)));
    for (let i = 0; i < humps; i++) {
      const t = (i + 0.5) / humps;
      const x = m.x + dx * t;
      const z = m.z + dz * t;
      const size = 0.26 + 0.05 * (i % 2);
      this.orb(this.beads, i % 2 ? 0x4cd5fa : 0x6fe0ff, x, 0.17, z, size, 0.22, size);
      const crest = 0.11 + 0.04 * (i % 2);
      this.orb(
        this.foamBubbles,
        i % 2 ? foamTone : mintTone,
        x - uz * 0.08,
        0.37,
        z + ux * 0.08,
        crest,
        crest,
        crest,
      );
    }
  }

  private runnerJet(m: Footprint) {
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.04) return;
    const width = Math.max(0.2, m.radius * 1.7);
    this.streamLine(m.x, m.z, m.end.x, m.end.z, width, width * 0.85, 0.3, waterTone);
    const head = Math.max(0.1, width * 0.36);
    this.orb(this.beads, 0xbff4ff, m.end.x, 0.31, m.end.z, head, head, head);
    const ux = dx / length;
    const uz = dz / length;
    this.orb(
      this.foamBubbles,
      lightTone,
      m.end.x - ux * width * 0.5,
      0.42,
      m.end.z - uz * width * 0.5,
      head * 0.62,
      head * 0.55,
      head * 0.62,
    );
  }

  private standpipeLine(m: Footprint) {
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    const blocked = m.id < 0;
    if (m.id === 2 && (length > 1.8 || this.mutator === 'M30')) {
      this.fanSpoke(m, dx, dz, length);
      return;
    }
    if (m.id === 2) {
      const width = Math.max(0.18, m.radius * 1.7);
      this.streamLine(m.x, m.z, m.end.x, m.end.z, width, width, 0.62, 0x5ad8fa);
      const head = Math.max(0.1, width * 0.34);
      this.orb(this.beads, paleTone, m.end.x, 0.62, m.end.z, head, head, head);
      return;
    }
    const color = blocked ? blockedTone : 0x2fa8d6;
    const width = blocked ? 0.1 : Math.max(0.075, m.radius * 2.4);
    this.streamLine(m.x, m.z, m.end.x, m.end.z, width, width * 0.7, 0.12, color);
    if (blocked) {
      this.ringAt(m.end.x, m.end.z, 0.34, blockedTone, 0.24);
      return;
    }
    if (length < 0.05) return;
    const height = 1.0;
    this.patch(m.end.x, m.end.z, 0.46, deepTone);
    this.put(this.columns, 0x45cdf5, m.end.x, height * 0.5, m.end.z, 0.34, height, 0.34);
    this.ringAt(m.end.x, m.end.z, 0.24, foamTone, height + 0.01);
    this.ringAt(m.end.x, m.end.z, 0.4, waterTone, 0.12);
    const time = this.reduced ? 0 : this.clock;
    for (let k = 0; k < 3; k++) {
      const angle = time * 2.2 + k * 2.094 + m.id * 0.5;
      const size = 0.07 + 0.02 * (k % 2);
      this.orb(
        this.beads,
        k === 0 ? paleTone : 0x9fe8ff,
        m.end.x + Math.cos(angle) * 0.17,
        height + 0.08 + 0.05 * Math.sin(time * 4 + k),
        m.end.z + Math.sin(angle) * 0.17,
        size,
        size * 1.15,
        size,
      );
    }
  }

  private fanSpoke(m: Footprint, dx: number, dz: number, length: number) {
    if (length < 0.1) return;
    const startY = 0.82;
    const endY = 0.14;
    const rise = Math.min(1.0, Math.max(0.35, length * 0.24));
    this.arcBetween(
      m.x,
      m.z,
      startY,
      m.end.x,
      m.end.z,
      endY,
      Math.max(0.16, m.radius * 0.85),
      rise,
      0x5ad8fa,
    );
    for (let k = 0; k < 3; k++) {
      const t = k === 0 ? 0.55 : k === 1 ? 0.82 : 1;
      const size = k === 2 ? 0.11 : 0.085;
      const x = m.x + dx * t;
      const z = m.z + dz * t;
      const y = startY + (endY - startY) * t + Math.sin(Math.PI * t) * rise;
      this.orb(this.beads, k === 2 ? foamTone : 0x7fe4ff, x, y + 0.05, z, size, size * 1.25, size);
    }
    this.ringAt(m.end.x, m.end.z, 0.28, waterTone, 0.14);
  }

  private sluiceLine(m: Footprint) {
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.04) return;
    if (m.id === 1) {
      const width = Math.max(0.18, m.radius * 4);
      this.streamLine(m.x, m.z, m.end.x, m.end.z, width, 1.0, 0.5, 0x55d4f7);
      const n = Math.min(6, Math.max(2, Math.ceil(length / 0.8)));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const size = 0.1 + 0.03 * (i % 2);
        this.orb(
          this.foamBubbles,
          i % 2 ? foamTone : lightTone,
          m.x + dx * t,
          0.94 + 0.04 * (i % 2),
          m.z + dz * t,
          size,
          size,
          size,
        );
      }
      return;
    }
    const burst = m.id === 2;
    const width = Math.max(0.18, m.radius * (burst ? 2.1 : 1.7));
    this.streamLine(m.x, m.z, m.end.x, m.end.z, width, width * 0.9, 0.36, burst ? 0x9fe8ff : waterTone);
    const head = Math.max(0.1, width * 0.34);
    this.orb(this.beads, foamTone, m.end.x, 0.36, m.end.z, head, head, head);
    if (burst) {
      this.ringAt(m.end.x, m.end.z, 0.42, foamTone, 0.22);
      for (let k = 0; k < 5; k++) {
        const angle = (k / 5) * Math.PI * 2 + m.id * 0.4;
        this.orb(
          this.beads,
          k % 2 ? 0xc8f6ff : 0x7fe4ff,
          m.end.x + Math.cos(angle) * 0.28,
          0.3 + 0.18 * (k % 2),
          m.end.z + Math.sin(angle) * 0.28,
          0.1,
          0.12,
          0.1,
        );
      }
    }
  }

  private slipwayTrail(m: Footprint) {
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.03) return;
    const width = Math.max(0.55, 2 * m.radius);
    const yaw = Math.atan2(dx, dz);
    const cx = (m.x + m.end.x) / 2;
    const cz = (m.z + m.end.z) / 2;
    this.put(this.paths, 0x2aa8d6, cx, 0.045, cz, width, 0.075, length, yaw);
    const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
    if (life > 0.12) {
      this.put(
        this.paths,
        0x9fe8ff,
        cx,
        0.075,
        cz,
        Math.max(0.08, width * 0.22),
        0.04,
        length * Math.min(0.9, life + 0.1),
        yaw,
      );
    }
    const px = -dz / length;
    const pz = dx / length;
    for (let k = 0; k < 2; k++) {
      const t = (k + 0.5) / 2;
      const side = (k === 0 ? -1 : 1) * width * 0.28;
      const size = 0.07 + 0.02 * (k % 2);
      this.orb(
        this.foamBubbles,
        k === 0 ? lightTone : 0xa8ecff,
        m.x + dx * t + px * side,
        0.08,
        m.z + dz * t + pz * side,
        size,
        size * 0.7,
        size,
      );
    }
  }

  private drawstringLine(m: Footprint) {
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.05) return;
    if (m.target !== undefined) {
      this.arcBetween(
        m.x,
        m.z,
        0.52,
        m.end.x,
        m.end.z,
        0.52,
        0.2,
        Math.min(0.65, 0.18 * length + 0.16),
        mintTone,
      );
      this.ringAt(m.x, m.z, 0.34, mintTone, 0.16);
      this.ringAt(m.end.x, m.end.z, 0.34, mintTone, 0.16);
      this.orb(this.beads, foamTone, m.x, 0.52, m.z, 0.12, 0.12, 0.12);
      this.orb(this.beads, foamTone, m.end.x, 0.52, m.end.z, 0.12, 0.12, 0.12);
      return;
    }
    const width = Math.max(0.2, m.radius * 1.7);
    this.streamLine(m.x, m.z, m.end.x, m.end.z, width, width * 0.9, 0.48, 0x55d4f7);
    const head = Math.max(0.1, width * 0.34);
    this.orb(this.beads, foamTone, m.end.x, 0.48, m.end.z, head, head, head);
  }

  private rebateLine(m: Footprint) {
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.03) return;
    if (m.duration > 1) {
      const width = Math.max(0.22, m.radius * 2.2);
      this.streamLine(m.x, m.z, m.end.x, m.end.z, width, width, 0.44, 0x3fc7ef);
      const radius = Math.max(0.24, m.radius * 2.4);
      this.orb(this.beads, 0x7fe4ff, m.end.x, 0.45, m.end.z, radius, radius * 1.1, radius);
      this.orb(
        this.beads,
        paleTone,
        m.end.x - radius * 0.25,
        0.45 + radius * 0.55,
        m.end.z - radius * 0.2,
        radius * 0.28,
        radius * 0.22,
        radius * 0.28,
      );
      return;
    }
    const width = Math.max(0.28, m.radius * 1.9);
    this.streamLine(m.x, m.z, m.end.x, m.end.z, width, width * 0.85, 0.46, waterTone);
    const head = Math.max(0.18, width * 0.62);
    this.orb(this.beads, 0x9fe8ff, m.end.x, 0.46, m.end.z, head, head * 1.05, head);
  }

  private mutatorPath(m: Footprint) {
    if (m.source === 'M01' || m.source === 'M05') {
      const dx = m.end.x - m.x;
      const dz = m.end.z - m.z;
      const length = Math.hypot(dx, dz);
      if (length < 0.05) return;
      const yaw = Math.atan2(dx, dz);
      const segments = Math.min(18, Math.max(2, Math.ceil(length / 0.8)));
      const step = length / segments;
      for (let i = 0; i < segments; i++) {
        const t = (i + 0.27) / segments;
        this.put(this.paths, 0x8fa7b8, m.x + dx * t, 0.11, m.z + dz * t, 0.1, 0.055, step * 0.5, yaw);
      }
      return;
    }
    const hammer = m.source === 'M13' || m.source === 'M14';
    const conductor = m.source === 'M16' || m.source === 'M17' || m.source === 'M18';
    const color = hammer ? gold : conductor ? mintTone : waterTone;
    const dx = m.end.x - m.x;
    const dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.04) return;
    if (m.duration > 1) {
      this.arcBetween(
        m.x,
        m.z,
        0.55,
        m.end.x,
        m.end.z,
        0.55,
        0.15,
        Math.min(0.55, 0.18 * length + 0.12),
        color,
      );
      this.orb(this.beads, color, m.end.x, 0.55, m.end.z, 0.14, 0.14, 0.14);
      return;
    }
    this.streamLine(m.x, m.z, m.end.x, m.end.z, 0.14, 0.14, 0.46, color);
    this.orb(this.beads, color, m.end.x, 0.46, m.end.z, 0.13, 0.13, 0.13);
  }

  private mutatorCharge(m: Footprint) {
    if (m.shape === 'ring') {
      const life = clamp01(m.remaining / Math.max(1e-6, m.duration));
      const color = m.source === 'M19' ? gold : m.source === 'M20' ? waterTone : mintTone;
      const radius = Math.max(0.3, m.radius) * (0.88 + 0.12 * life);
      this.ringAt(m.x, m.z, radius, color, 0.15);
      this.ringAt(m.x, m.z, radius * 0.62, lightTone, 0.18);
      return;
    }
    this.orb(this.beads, 0x7fe4ff, m.x, 0.44, m.z, 0.22, 0.22, 0.22);
    this.ringAt(m.x, m.z, Math.max(0.3, m.radius), foamTone, 0.16);
  }

  private hasRingNear(x: number, z: number) {
    const effects = this.effects;
    for (let i = 0; i < effects.length; i++) {
      const mark = effects[i];
      if (mark.source !== 'W05' || mark.shape !== 'ring' || mark.duration > 1) continue;
      if (Math.abs(mark.x - x) < 0.06 && Math.abs(mark.z - z) < 0.06) return true;
    }
    return false;
  }

  private charge(m: Footprint, game: GameView) {
    switch (m.source) {
      case 'W01': {
        if (m.duration > 1) {
          const mark = m as FoamMark;
          if (mark.foam === 'diluted') this.foamDiluted(mark);
          else this.foamRound(mark);
          return;
        }
        this.foamBubble(m);
        return;
      }
      case 'W02':
        this.ridgeFront(m);
        return;
      case 'W03':
        if (m.duration > 1) this.ballerBurst(m);
        else this.baller(m, game);
        return;
      case 'W04':
        if (m.shape === 'disk') this.crosscutBall(m);
        else this.crosscutRing(m);
        return;
      case 'W05': {
        const mark = m as CastMark;
        if (m.shape === 'ring') {
          if (m.duration > 1) this.returnMainHit(m);
          else if (mark.toroid) this.returnMainToroid(m, mark);
          else this.returnMain(m);
          return;
        }
        if (mark.toroid && mark.arrival) {
          this.returnMainArrival(m);
          return;
        }
        if (this.hasRingNear(m.x, m.z)) return;
        this.orb(
          this.beads,
          0x8fe6ff,
          m.x,
          0.56,
          m.z,
          Math.max(0.13, m.radius * 0.75),
          Math.max(0.13, m.radius * 0.75),
          Math.max(0.13, m.radius * 0.75),
        );
        return;
      }
      case 'W06':
        this.hydrogenic(m, game);
        return;
      case 'W08':
        if (m.id < 0) this.ringAt(m.x, m.z, Math.max(0.3, m.radius), blockedTone, 0.18);
        else this.ringAt(m.x, m.z, Math.max(0.3, m.radius), waterTone, 0.16);
        return;
      case 'W10':
        this.patch(m.x, m.z, Math.max(0.35, m.radius), deepTone);
        this.ringAt(m.x, m.z, Math.max(0.3, m.radius), waterTone, 0.14);
        return;
      case 'W11': {
        const radius = Math.max(0.28, m.radius * 1.1);
        this.ringAt(m.x, m.z, radius, m.target === undefined ? waterTone : mintTone, 0.18);
        if (m.target !== undefined) this.orb(this.beads, foamTone, m.x, 0.5, m.z, 0.11, 0.13, 0.11);
        return;
      }
      case 'W12': {
        const radius = Math.max(0.35, m.radius);
        this.patch(m.x, m.z, radius * 1.1, deepTone);
        this.ringAt(m.x, m.z, radius, foamTone, 0.14);
        this.orb(this.beads, 0x3fc7ef, m.x, 0.24, m.z, 0.32, 0.26, 0.34);
        this.orb(this.beads, 0x9fe8ff, m.x, 0.44, m.z, 0.16, 0.13, 0.16);
        this.bubbleCluster(m.x, m.z, 0.2, 0.1, m.id * 23, false);
        return;
      }
      default:
        if (m.source[0] === 'M') {
          this.mutatorCharge(m);
          return;
        }
        this.orb(
          this.beads,
          waterTone,
          m.x,
          0.43,
          m.z,
          Math.max(0.2, m.radius),
          Math.max(0.2, m.radius),
          Math.max(0.2, m.radius),
        );
        this.ringAt(m.x, m.z, Math.max(0.3, m.radius + 0.08), foamTone, 0.16);
    }
  }

  private path(m: Footprint) {
    switch (m.source) {
      case 'W01': {
        const mark = m as FoamMark;
        if (mark.foam === 'cone') this.foamCone(mark);
        else this.foamStrip(mark);
        return;
      }
      case 'W02':
        this.ridgeStrip(m);
        return;
      case 'W04':
        this.crosscutSpike(m);
        return;
      case 'W05':
        this.glave(m);
        return;
      case 'W07':
        this.runnerJet(m);
        return;
      case 'W08':
        this.standpipeLine(m);
        return;
      case 'W09':
        this.sluiceLine(m);
        return;
      case 'W10':
        this.slipwayTrail(m);
        return;
      case 'W11':
        this.drawstringLine(m);
        return;
      case 'W12':
        this.rebateLine(m);
        return;
      default:
        if (m.source[0] === 'M') {
          this.mutatorPath(m);
          return;
        }
        this.streamLine(
          m.x,
          m.z,
          m.end.x,
          m.end.z,
          Math.max(0.12, m.radius * 1.4),
          Math.max(0.12, m.radius * 1.4),
          0.44,
          waterTone,
        );
        this.orb(
          this.beads,
          foamTone,
          m.end.x,
          0.44,
          m.end.z,
          Math.max(0.1, m.radius * 0.9),
          Math.max(0.1, m.radius * 0.9),
          Math.max(0.1, m.radius * 0.9),
        );
    }
  }

  draw(game: GameView, reduced = false, detail = 1) {
    this.clear();
    if (game.phase !== 'combat') return;
    this.reduced = reduced;
    this.detail = T.MathUtils.clamp(detail, 0, 1);
    if (!reduced) this.clock += 1 / 60;
    waterTime.value = this.clock;
    const effects = game.effects;
    this.effects = effects ?? [];
    this.mutator = game.player.mutator;
    if (!effects) return;
    for (const m of effects) {
      if (m.remaining <= 0 || (m.source[0] !== 'W' && m.source[0] !== 'M')) continue;
      if (m.shape === 'line') this.path(m);
      else this.charge(m, game);
    }
    for (const mesh of this.meshes) {
      if (!mesh.count) continue;
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }
}
