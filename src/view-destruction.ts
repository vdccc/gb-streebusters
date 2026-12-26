import * as T from 'three';
import { STREET_PROP_LIMIT, type StreetProp, type StreetScenery } from './destruction';

// Two static batches for the entire district, one transient batch for flying pieces.
const BOX = new T.BoxGeometry(1, 1, 1);
const DRUM = new T.CylinderGeometry(0.5, 0.5, 1, 10);
const PAINT = new T.MeshStandardMaterial({ roughness: 0.79, metalness: 0.12 });
const TIMBER = 0xc98b57,
  DARK = 0x423e3e,
  STEEL = 0x638795,
  SAFETY = 0xf6a335,
  TAPE = 0xffe6a8;
const colours = {
  sawhorse: [SAFETY, TAPE, DARK],
  drum: [STEEL, TAPE, DARK],
  crate: [TIMBER, 0x825640, 0xe7b47e],
};

function batch(geometry: T.BufferGeometry, cap: number) {
  const mesh = new T.InstancedMesh(geometry, PAINT, cap);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}
const MAX_CHIPS = 80;
function chip() {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, age: 99, size: 0, tint: 0 };
}

export class DestructionView {
  readonly group = new T.Group();
  // The intact crate uses the most boxes; a drum uses six cylinders.
  private boxes = batch(BOX, 13 * STREET_PROP_LIMIT);
  private drums = batch(DRUM, 6 * STREET_PROP_LIMIT);
  private chips = batch(BOX, MAX_CHIPS);
  private pieces = Array.from({ length: MAX_CHIPS }, chip);
  private brush = new T.Object3D();
  private color = new T.Color();
  private last?: StreetScenery;
  private revision = -1;
  private stages: number[] = [];
  private cursor = 0;

  constructor() {
    this.chips.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.group.add(this.boxes, this.drums, this.chips);
  }

  draw(scenery: StreetScenery | undefined, dt: number, reduced: boolean, detail = 1) {
    this.group.visible = !!scenery;
    if (!scenery) return;
    const fresh = this.last !== scenery;
    if (fresh) {
      this.last = scenery;
      this.stages.length = 0;
      for (const piece of this.pieces) piece.age = 99;
    }
    if (fresh || this.revision !== scenery.revision) {
      this.boxes.count = this.drums.count = 0;
      for (const [i, prop] of scenery.props.entries()) {
        this.model(prop);
        if (!fresh && prop.stage > this.stages[i] && !reduced) this.scatter(prop, detail);
        this.stages[i] = prop.stage;
      }
      this.finish(this.boxes);
      this.finish(this.drums);
      this.revision = scenery.revision;
    }
    if (reduced) {
      for (const piece of this.pieces) piece.age = 99;
      this.chips.count = 0;
    } else this.animate(Math.min(dt, 0.1));
  }

  private finish(mesh: T.InstancedMesh) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private put(mesh: T.InstancedMesh, tint: number) {
    const i = mesh.count++;
    this.brush.updateMatrix();
    mesh.setMatrixAt(i, this.brush.matrix);
    mesh.setColorAt(i, this.color.setHex(tint));
  }

  private model(p: StreetProp) {
    const cs = Math.cos(p.angle),
      sn = Math.sin(p.angle);
    const part = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      tint: number,
      tilt = 0,
      round = false,
    ) => {
      this.brush.position.set(p.x + x * cs + z * sn, y, p.z - x * sn + z * cs);
      this.brush.rotation.set(0, p.angle, tilt, 'YXZ');
      this.brush.scale.set(w, h, d);
      this.put(round ? this.drums : this.boxes, tint);
    };
    if (p.stage === 2) {
      // Low broken slats/bolts show where a route has been cleared.
      for (let i = 0; i < 3; i++)
        part(
          -0.25 + i * 0.23,
          0.032,
          Math.sin(i * 3.9) * 0.33,
          0.13 + i * 0.06,
          0.046,
          0.095,
          colours[p.kind][i],
        );
      return;
    }
    const dent = p.stage === 1;
    part(0.04, 0.018, 0.06, 0.88, 0.023, 0.6, 0x554f49);
    if (p.kind === 'drum') {
      part(0, 0.41, 0, 0.66, 0.77, dent ? 0.46 : 0.66, STEEL, dent ? -0.19 : 0, true);
      for (const y of [0.19, 0.6])
        part(0, y, 0, 0.69, 0.064, dent ? 0.49 : 0.69, DARK, dent ? -0.19 : 0, true);
      part(0, 0.43, 0, 0.68, 0.14, dent ? 0.49 : 0.68, TAPE, dent ? -0.19 : 0, true);
      part(dent ? -0.11 : 0, 0.8, 0, 0.65, 0.035, 0.65, STEEL, dent ? 0.47 : 0, true);
      part(0.13, 0.84, 0.1, 0.1, 0.032, 0.1, DARK, 0, true);
    } else if (p.kind === 'crate') {
      part(0, 0.34, 0, 0.75, 0.55, 0.61, 0x825640);
      for (let i = 0; i < 4; i++) {
        if (dent && i === 1) continue;
        part(-0.29 + 0.19 * i, 0.38, 0.31, 0.17, 0.59, 0.037, TIMBER);
        part(-0.29 + 0.19 * i, 0.655, 0, 0.17, 0.041, 0.64, 0xd9a374);
      }
      part(0, 0.39, 0.348, 0.79, 0.099, 0.05, 0xe7b47e, dent ? -0.62 : 0.48);
      for (const x of [-0.28, 0.28]) part(x, 0.08, 0, 0.12, 0.14, 0.71, DARK);
    } else {
      for (const x of [-0.34, 0.34]) {
        part(x, 0.08, 0, 0.15, 0.12, 0.64, DARK);
        part(x, 0.36, 0, 0.08, 0.56, 0.1, TIMBER, dent ? 0.18 : 0);
      }
      const tilt = dent ? -0.27 : 0;
      part(0, 0.55, 0, 0.97, 0.28, 0.13, SAFETY, tilt);
      for (const x of [-0.32, 0, 0.32])
        for (const z of [-0.068, 0.068])
          part(x, 0.55 + x * tilt, z, 0.102, 0.26, 0.013, TAPE, -0.34 + tilt);
    }
  }

  private scatter(p: StreetProp, detail: number) {
    let seed = p.cell * 21 + 7 * p.stage;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const count = Math.ceil((p.stage === 2 ? 11 : 4) * (0.35 + 0.65 * detail));
    for (let i = 0; i < count; i++) {
      const c = this.pieces[this.cursor++ % MAX_CHIPS],
        angle = rand() * Math.PI * 2,
        speed = 0.4 + 1.75 * rand();
      c.x = p.x + 0.16 * Math.cos(angle);
      c.z = p.z + 0.16 * Math.sin(angle);
      c.y = 0.3 + rand() * 0.29;
      c.vx = Math.cos(angle) * speed;
      c.vz = Math.sin(angle) * speed;
      c.vy = 1.25 + rand() * 1.85;
      c.age = 0;
      c.spin = rand() * 14 - 7;
      c.size = (p.stage === 2 ? 0.13 : 0.065) * (0.6 + rand());
      c.tint = colours[p.kind][i % 3];
    }
  }

  private animate(dt: number) {
    this.chips.count = 0;
    for (const c of this.pieces) {
      if (c.age >= 1.5) continue;
      c.age += dt;
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      c.vy -= 9.81 * dt;
      c.y += c.vy * dt;
      if (c.y < 0.052) {
        c.y = 0.052;
        c.vy = c.vy < -0.45 ? -c.vy * 0.25 : 0;
        const drag = Math.exp(-11 * dt);
        c.vx *= drag;
        c.vz *= drag;
      }
      const size = c.size * Math.max(0, Math.min(1, (1.5 - c.age) * 3));
      this.brush.position.set(c.x, c.y, c.z);
      this.brush.rotation.set(c.spin * c.age, c.spin * 0.4, c.spin * c.age * 0.7);
      this.brush.scale.set(size * 1.6, size * 0.56, size);
      this.put(this.chips, c.tint);
    }
    if (this.chips.count) this.finish(this.chips);
  }
}
