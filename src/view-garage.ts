import * as T from 'three';
import type { Player, Point } from './model';
import { GroundBatch, sculpt, smooth, type Sculpt } from './view-craft';
import { cabHeading, RescueMech } from './view-mech';

const seam = 0x07121e;
const hull = 0x162c42;
const frame = 0x304c64;
const steel = 0x708fa4;
const enamel = 0xc3dce6;
const lamp = 0xa2f4ff;
const warning = 0xffaa38;
const ready = 0x8dffe7;
const axle = Math.PI / 2;
export const PLATES = [-1.28, 0, 1.28] as const;
export const PLATE_DISTANCE = 4;

// The two folded jacks sit behind the drive, leaving the pressure arm clear.
function jack(p: Sculpt, x: number) {
  p.box(x, 0.04, -1.14, 0.46, 0.2, 0.82, seam);
  p.box(x, 0.16, -1.18, 0.36, 0.16, 0.65, frame);
  p.part('box', x, 0.61, -1.34, 0.2, 0.93, 0.25, warning, -0.43);
  p.part('box', x, 0.59, -1.11, 0.12, 0.82, 0.11, steel, -0.61);
  p.part('box', x, 0.42, -0.99, 0.16, 0.48, 0.16, hull, -0.61);
  p.part('box', x, 1.12, -1.18, 0.21, 0.2, 0.83, warning, -0.31);
  p.box(x, 1.24, -0.78, 0.25, 0.27, 0.22, seam);
  p.box(x, 1.24, -0.65, 0.19, 0.13, 0.08, lamp);
  for (const [y, z] of [
    [0.24, -1.16],
    [1, -1.52],
  ]) {
    p.part('tube', x, y, z, 0.36, 0.37, 0.36, hull, 0, 0, axle);
    p.part('tube', x, y, z, 0.24, 0.39, 0.24, steel, 0, 0, axle);
    p.part('tube', x, y, z, 0.12, 0.42, 0.12, seam, 0, 0, axle);
  }
}

function turntable(p: Sculpt) {
  p.part('tube', 0, -0.025, 0, 3.26, 0.045, 3.26, seam);
  p.part('tube', 0, -0.018, 0, 3.05, 0.034, 3.05, steel);
  p.part('tube', 0, -0.013, 0, 2.93, 0.026, 2.93, hull);
  p.part('tube', 0, -0.006, 0, 2.47, 0.018, 2.47, seam);
  p.part('tube', 0, -0.002, 0, 2.21, 0.016, 2.21, frame);
  for (let i = 0; i < 12; i++) {
    const angle = ((i + 0.5) * Math.PI) / 6;
    const x = Math.sin(angle),
      z = Math.cos(angle);
    p.part('box', x * 1.29, 0.007, z * 1.29, 0.57, 0.017, 0.068, lamp, 0, angle);
    p.part('box', x * 0.98, 0.008, z * 0.98, 0.09, 0.01, 0.09, seam, 0, angle);
  }
  for (const side of [-1, 1]) {
    jack(p, side * 0.81);
    p.box(side * 0.52, 0.01, 0, 0.035, 0.01, 1.16, enamel);
  }
}

function reel(p: Sculpt, z: number, hose: number) {
  p.box(2.94, 0.05, z, 0.98, 0.17, 1.16, seam);
  p.box(3.21, 0.56, z, 0.18, 1, 0.45, frame);
  for (let i = 0; i < 5; i++) {
    p.part('tube', 2.69 + i * 0.107, 0.78, z, 0.92, 0.096, 0.92, hose, 0, 0, axle);
  }
  for (const x of [2.59, 3.18]) {
    p.part('tube', x, 0.78, z, 1.08, 0.085, 1.08, steel, 0, 0, axle);
  }
  p.part('tube', 2.54, 0.78, z, 0.9, 0.04, 0.9, hull, 0, 0, axle);
  for (let i = 0; i < 3; i++) {
    p.part('box', 2.5, 0.78, z, 0.06, 0.095, 0.91, frame, (i * Math.PI) / 3);
  }
  p.part('tube', 2.46, 0.78, z, 0.36, 0.16, 0.36, hose, 0, 0, axle);
  p.part('tube', 2.36, 0.78, z, 0.21, 0.1, 0.21, seam, 0, 0, axle);
  p.part('tube', 2.68, 0.41, z + 0.4, 0.11, 0.74, 0.11, hose);
}

function serviceWall(p: Sculpt) {
  p.box(4.87, 2.6, 4, 0.25, 7, 36, seam);
  for (let z = -10; z <= 18; z += 4) {
    p.box(4.72, 1.7, z, 0.12, 3.5, 3.8, hull);
    p.box(4.54, 1.7, z - 1.98, 0.53, 4, 0.34, frame);
    p.box(4.23, 1.72, z - 1.98, 0.1, 3.9, 0.23, hull);
    p.box(4.16, 1.58, z - 1.98, 0.06, 1.4, 0.06, lamp);
    p.box(4.52, 2.82, z, 0.26, 0.3, 3.65, seam);
    p.box(4.36, 2.74, z, 0.07, 0.08, 2.94, lamp);
    p.part('box', 4.58, 1.73, z, 0.1, 0.2, 4.05, 0x21384c, 0.49);
    for (const y of [0.35, 0.72]) {
      p.part('tube', 4.32, y, z, 0.23, 3.94, 0.23, y < 0.5 ? frame : 0x1b6290, axle);
      p.part('tube', 4.32, y, z, 0.29, 0.13, 0.29, steel, axle);
    }
  }
  reel(p, 0.78, 0x259cce);
  reel(p, 2.08, 0xe78837);
}

function returnPipes(p: Sculpt) {
  p.box(-5.3, -0.02, 4, 1, 0.06, 32, hull);
  for (const x of [-5.1, -5.51]) {
    p.part('tube', x, 0.14, 4, 0.31, 32, 0.31, x < -5.2 ? frame : 0x18517b, axle);
    for (let z = -8; z < 20; z += 3) {
      p.part('tube', x, 0.14, z, 0.38, 0.18, 0.38, steel, axle);
      p.part('tube', x, 0.14, z, 0.4, 0.11, 0.4, hull, axle);
    }
  }
}

// Stencilled two-tile graduations read from the near side of the trough.
function distance(p: Sculpt, z: number, segments: string) {
  const x = -2.43;
  for (let i = 0; i < 3; i++) {
    const row = x + (1 - i) * 0.18;
    if (segments.includes('abc'[i])) p.box(row, -0.004, z, 0.046, 0.01, 0.24, enamel);
  }
  for (let i = 0; i < 4; i++) {
    if (!segments.includes('defg'[i])) continue;
    const column = z + (i % 2 ? 0.1 : -0.1);
    p.box(x + (i < 2 ? 0.09 : -0.09), -0.004, column, 0.17, 0.01, 0.04, enamel);
  }
}

function lane(p: Sculpt) {
  p.box(0, -0.16, 4, 35, 0.2, 48, seam);
  for (let z = -6; z <= 15; z++) {
    p.box(0, -0.04, z + 0.5, 4.08, 0.05, 0.988, z % 2 ? 0x1d394f : 0x1b344a);
    for (const side of [-1, 1]) {
      p.box(side * 3.32, -0.04, z + 0.5, 2.46, 0.05, 0.983, hull);
      p.box(side * 4.7, -0.04, z + 0.5, 0.18, 0.05, 0.95, frame);
    }
  }
  for (const side of [-1, 1]) {
    const x = side * 1.99;
    p.box(x, -0.008, 5, 0.05, 0.01, 10.12, steel);
    for (let i = 0; i <= 40; i++) {
      const length = i % 4 === 0 ? 0.37 : 0.13;
      p.box(x - (side * length) / 2, -0.007, i / 4, length, 0.012, 0.039, steel);
    }
    for (let z = -3; z < 12; z += 2) {
      p.box(side * 2.87, -0.012, z, 0.22, 0.014, 1.96, seam);
      p.box(side * 2.87, -0.001, z, 0.065, 0.012, 1.52, lamp);
    }
  }
  for (let z = 1.75; z < 10; z += 0.5) p.box(0, -0.006, z, 0.036, 0.01, 0.23, steel);
  distance(p, 2, 'abcef');
  distance(p, 4, 'bdeg');
  distance(p, 6, 'abcdfg');
  distance(p, 8, 'abcdefg');
  distance(p, 9.79, 'eg');
  distance(p, 10.1, 'acdefg');

  p.box(0, -0.004, 10, 4.03, 0.018, 0.063, enamel);
  p.box(0, 0.08, 10.42, 4.4, 0.25, 0.46, seam);
  for (let i = -8; i <= 8; i++) {
    p.part('box', i * 0.245, 0.21, 10.42, 0.11, 0.025, 0.37, warning, 0, 0.48);
  }
}

function plate(p: Sculpt, x: number) {
  const z = PLATE_DISTANCE;
  p.part('tube', x, 0.008, z, 1.08, 0.062, 1.08, seam);
  p.part('tube', x, 0.043, z, 0.97, 0.04, 0.97, warning);
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6;
    const dx = Math.sin(angle) * 0.413,
      dz = Math.cos(angle) * 0.413;
    p.part('box', x + dx, 0.067, z + dz, 0.111, 0.012, 0.111, seam, 0, angle + 0.39);
  }
  p.part('tube', x, 0.078, z, 0.748, 0.036, 0.748, seam);
  p.part('tube', x, 0.1, z, 0.59, 0.024, 0.59, enamel);
  p.part('tube', x, 0.113, z, 0.466, 0.021, 0.466, hull);
  p.part('tube', x, 0.128, z, 0.233, 0.023, 0.233, warning);
}

function confirmation(p: Sculpt) {
  p.part('tube', 0, 0.136, 0, 0.72, 0.028, 0.72, ready);
  p.part('box', -0.069, 0.158, -0.126, 0.082, 0.019, 0.225, seam, 0, -0.72);
  p.part('box', 0, 0.158, 0.074, 0.082, 0.019, 0.39, seam, 0, 0.81);
  for (const side of [-1, 1]) {
    p.box(0, 0.013, side * 0.66, 0.27, 0.04, 0.068, ready);
    p.box(side * 0.56, 0.013, 0, 0.068, 0.04, 0.27, ready);
  }
}

// One soft stamp for the contact shadows and the light spilling out of the recessed rails.
function floorLighting() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 2);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size - 0.5;
    const z = (Math.floor(i / size) + 0.5) / size - 0.5;
    pixels[i * 2 + 1] = 255 * Math.max(0, 1 - 4 * (x * x + z * z)) ** 3;
  }
  // Three samples the green channel of alphaMap.
  const stamp = new T.DataTexture(pixels, size, size, T.RGFormat);
  stamp.magFilter = stamp.minFilter = T.LinearFilter;
  stamp.needsUpdate = true;
  const batch = new GroundBatch(24, 0.78);
  batch.mesh.material.alphaMap = stamp;
  let i = 0;
  batch.at(i++, 0.17, 0.012, -0.15, 2.45, 1.83, 0x01050b);
  for (const x of PLATES) batch.at(i++, x + 0.07, -0.003, PLATE_DISTANCE - 0.05, 1.83, 1.84, seam);
  for (const side of [-1, 1]) {
    batch.at(i++, 0.2 * side, 0.012, 0.05, 0.75, 0.98, seam);
    batch.at(i++, 0.86 * side, 0.012, -1.14, 1.42, 1.66, seam);
    for (let z = -3; z < 12; z += 2) {
      batch.at(i++, 2.87 * side, -0.011, z, 0.88, 3.28, 0x297297);
    }
  }
  batch.show(i);
  return batch.mesh;
}

export class GarageView {
  readonly stage = document.querySelector<HTMLElement>('#garage-stage')!;
  readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 72);
  private readonly bay = new T.Group();
  private readonly mech = new RescueMech();
  private readonly indicators: T.Mesh[] = [];
  private framed = false;

  constructor(at: Point) {
    const bay = this.bay;
    bay.position.set(at.x, 0, at.z);
    const shop = sculpt((paint) => {
      lane(paint);
      turntable(paint);
      serviceWall(paint);
      returnPipes(paint);
      for (const x of PLATES) plate(paint, x);
    });
    bay.add(shop, floorLighting(), this.mech.group);
    const hit = sculpt(confirmation);
    for (const x of PLATES) {
      const mark = this.indicators.length ? hit.clone() : hit;
      mark.position.set(x, 0, PLATE_DISTANCE);
      this.indicators.push(mark);
      bay.add(mark);
    }

    const fill = new T.HemisphereLight(0xcbe5ff, 0x497aac, 1.95);
    const key = new T.DirectionalLight(0xfff4df, 2.5);
    key.position.set(-5, 8, 6);
    const rim = new T.DirectionalLight(0x71ceff, 1.85);
    rim.position.set(6, 3, -4);
    this.scene.add(bay, fill, key, rim);
  }

  resize(renderer: T.WebGLRenderer) {
    const stage = this.stage.getBoundingClientRect();
    this.framed = stage.width > 0 && stage.height > 0;
    if (!this.framed) return;
    const canvas = renderer.domElement.getBoundingClientRect();
    const left = stage.left - canvas.left,
      bottom = canvas.bottom - stage.bottom;
    renderer.setViewport(left, bottom, stage.width, stage.height);
    renderer.setScissor(left, bottom, stage.width, stage.height);

    // Look down the length of the trough a little more on narrow screens. Fit the
    // lift, ten-tile finish line and the outermost rotor sweep in camera space.
    const aspect = stage.width / stage.height;
    const narrow = 1 - smooth(0.9, 2.9, aspect);
    const yaw = 0.31 + narrow * 0.49;
    const pitch = 0.48 + narrow * 0.31;
    const side = Math.sin(yaw),
      forward = Math.cos(yaw);
    const camera = this.camera;
    const origin = this.bay.position;
    camera.position.set(-forward, Math.tan(pitch), side).multiplyScalar(23).add(origin);
    camera.lookAt(origin);
    const right = 10.52 * forward + 2.27 * side;
    const base = Math.max(10.44 * side + 2.74 * forward, 6.35 * side + 4.4 * forward);
    const low = -base * Math.sin(pitch) - 0.12;
    const high = 2.32;
    const half = Math.max((high - low) * 0.5, ((right + 2) * 0.5) / aspect);
    camera.left = (right - 2) * 0.5 - half * aspect;
    camera.right = (right - 2) * 0.5 + half * aspect;
    camera.top = (high + low) * 0.5 + half;
    camera.bottom = (high + low) * 0.5 - half;
    camera.updateProjectionMatrix();
  }

  draw(renderer: T.WebGLRenderer, player: Player, reduced: boolean, hits: number) {
    // Clear the full drawing buffer, not only the stage: its bounds can move
    // independently of the canvas when the fitting shelf wraps.
    renderer.clear();
    if (!this.framed) return;
    this.mech.group.rotation.y = cabHeading(player);
    this.mech.pose(player, 0, reduced, false);
    for (let i = 0; i < this.indicators.length; i++) {
      this.indicators[i].visible = (hits & (1 << i)) !== 0;
    }
    renderer.setScissorTest(true);
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(false);
  }
}
