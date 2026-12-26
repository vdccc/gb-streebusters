import * as T from 'three';
import { DROP_LIMIT, RELEASE_AT, LANDED_AT, type BottleDrop } from './bottle-flights';
import type { AirDrop, GameEvent, Point } from './model';
import { groundRing, sculpt, smooth, type Sculpt } from './view-craft';
import { machines } from './view-models';

const TAU = Math.PI * 2;
const SCARS = 4;
const MAX_CHIPS = 80;
const MAX_DROPS = 2;
const SMALL = 0.76;
const RELEASE = 0.5;
const ALTITUDE = 3.72;
const ink = 0x29272b;
const rubble = [0x454451, 0x776b62, 0x918479, 0xa59581];
const flat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });

// Build crisp silhouettes in world units instead of one-pixel lines that disappear in the map view.
function pavementScar() {
  const vertices: number[] = [],
    colors: number[] = [];
  const color = new T.Color();
  function point(x: number, z: number) {
    vertices.push(x, 0, z);
    colors.push(color.r, color.g, color.b);
  }
  function strip(
    x: number,
    z: number,
    ex: number,
    ez: number,
    width: number,
    tip: number,
    tint: number,
  ) {
    color.setHex(tint);
    const length = Math.hypot(ex - x, ez - z);
    const nx = (ez - z) / length,
      nz = (x - ex) / length;
    point(x + width * nx, z + width * nz);
    point(x - width * nx, z - width * nz);
    point(ex + tip * nx, ez + tip * nz);
    point(ex + tip * nx, ez + tip * nz);
    point(x - width * nx, z - width * nz);
    point(ex - tip * nx, ez - tip * nz);
  }
  let seed = 41;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  // Each fissure kinks and tapers; the exposed aggregate catches light on one edge.
  for (let arm = 0; arm < 10; arm++) {
    const angle = (TAU * (arm + 0.45 * rand())) / 10;
    let x = Math.cos(angle) * 0.1,
      z = Math.sin(angle) * 0.1;
    for (let j = 0; j < 4; j++) {
      const a = angle + (rand() - 0.5) * 0.88,
        length = 0.34 + rand() * 0.36;
      const ex = x + Math.cos(a) * length,
        ez = z + Math.sin(a) * length;
      const w = 0.074 * (1 - j / 5);
      strip(x + 0.023, z + 0.032, ex + 0.023, ez + 0.032, w * 1.25, j === 3 ? 0 : w, 0xaf9786);
      strip(x, z, ex, ez, w, j === 3 ? 0 : w * 0.83, ink);
      if (j === 1 || j === 2) {
        const fork = a + (arm % 2 ? 1 : -1) * (0.5 + rand() * 0.58);
        strip(
          ex,
          ez,
          ex + Math.cos(fork) * (0.35 + rand() * 0.38),
          ez + Math.sin(fork) * 0.57,
          w * 0.72,
          0,
          ink,
        );
      }
      x = ex;
      z = ez;
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  return geo;
}

// One baked silhouette for the whole fictional carrier, including the fan housings.
function carrier(paint: Sculpt) {
  const dark = 0x293b3c;
  const armor = 0x57644e;
  const upper = 0x89967a;
  const metal = 0x758486;
  const hazard = 0xf6a343;
  paint.part('bevel', 0, 0.04, 0, 1.58, 0.43, 2.32, dark);
  paint.part('bevel', 0, 0.29, 0.14, 1.23, 0.36, 1.92, armor);
  paint.part('bevel', 0, 0.44, 0.26, 0.94, 0.19, 1.13, upper);
  paint.part('bevel', 0, 0.36, 0.91, 0.81, 0.19, 0.64, 0x2d6570, -0.18);
  paint.box(0, 0.153, 1.15, 0.54, 0.12, 0.125, 0xbff5ef);
  paint.box(0, -0.16, -0.12, 1.06, 0.18, 1.31, 0x392c30);
  paint.box(0, -0.247, -0.12, 0.62, 0.025, 0.94, 0xffc45b);
  for (const side of [-1, 1]) {
    const x = side * 0.27;
    paint.box(x, 0.523, 0.04, 0.09, 0.028, 0.68, metal);
    paint.part('box', side * 0.44, 0.36, -0.88, 0.12, 0.45, 0.36, upper, -0.46, 0, side * 0.31);
    paint.box(side * 0.55, 0.219, -1.059, 0.19, 0.13, 0.09, 0xff7048);
    for (const z of [-0.79, 0.78]) {
      const px = side * 1.33;
      paint.part('box', side * 0.89, 0.16, z * 0.84, 0.9, 0.18, 0.32, armor, 0, z * side * 0.34);
      paint.part('bevel', px, 0.16, z, 1.03, 0.25, 1.04, dark);
      paint.part('tube', px, 0.306, z, 0.913, 0.097, 0.913, metal);
      paint.part('tube', px, 0.364, z, 0.692, 0.034, 0.692, 0x1b2c2d);
      for (const sweep of [-0.54, 0.54])
        paint.part('box', px, 0.39, z, 0.67, 0.03, 0.115, 0x576b69, 0, sweep);
      paint.part('tube', px, 0.435, z, 0.176, 0.067, 0.176, armor);
      paint.part('box', px + side * 0.38, 0.304, z, 0.14, 0.078, 0.32, hazard);
    }
  }
}

function batch(geometry: T.BufferGeometry, material: T.Material, capacity: number) {
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return mesh;
}
function fragment() {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, age: 99, size: 0, tint: 0 };
}

function canister(p: Sculpt) {
  const violet = 0xa945f0;
  const steel = 0x372751;
  const brass = 0xffc246;
  p.part('tube', 0, 0.61, 0, 0.61, 0.87, 0.61, violet);
  for (const y of [0.18, 1.04]) {
    p.part('ball', 0, y, 0, 0.61, 0.39, 0.61, violet);
    p.part('tube', 0, y, 0, 0.63, 0.065, 0.63, 0xe7bfff);
  }
  p.part('tube', 0, 0.08, 0, 0.62, 0.15, 0.62, steel);
  p.part('tube', 0, 1.23, 0, 0.22, 0.16, 0.22, steel);
  p.part('tube', 0, 1.35, 0, 0.13, 0.22, 0.13, brass);
  p.part('tube', 0, 1.47, 0, 0.38, 0.09, 0.38, 0xff613d);
  p.part('tube', 0.14, 1.34, 0, 0.15, 0.25, 0.15, brass, 0, 0, Math.PI / 2);
  p.part('tube', -0.15, 1.34, 0.08, 0.25, 0.12, 0.25, steel, Math.PI / 2);
  p.part('tube', -0.15, 1.34, 0.15, 0.18, 0.03, 0.18, 0xf6faff, Math.PI / 2);
}

// A single carrier is enough: even under reserve pressure it leaves before the next flight.
export class BottleFlightView {
  private readonly drone = sculpt((p) => {
    p.part('bevel', 0, 0.14, 0, 0.95, 0.48, 0.93, 0x442d60);
    for (const side of [-1, 1]) p.part('box', 0, 0.12, 0, 2.5, 0.13, 0.15, 0xdac1ff, 0, side * 0.7);
    p.box(0, 0.39, 0, 0.74, 0.08, 0.65, 0x9d40f5);
    p.box(0, 0.45, 0, 0.52, 0.03, 0.14, 0xffffff);
    p.box(0, 0.45, 0, 0.14, 0.03, 0.54, 0xffffff);
  });
  private readonly rotors: T.Mesh[] = [];
  private readonly bottles: T.Mesh[] = [];
  private readonly pads: T.Mesh[] = [];

  constructor(group: T.Group) {
    const prop = sculpt((p) => p.box(0, 0, 0, 1.08, 0.04, 0.095, 0x273953));
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const rotor = prop.clone();
        rotor.position.set(x * 0.91, 0.33, z * 0.77);
        this.rotors.push(rotor);
        this.drone.add(rotor);
      }
    this.drone.name = 'Reserve quadcopter';
    this.drone.scale.setScalar(0.75);
    group.add(this.drone);
    const cargo = sculpt(canister);
    const halo = new T.Mesh(groundRing(0.55, 0.69, 8), new T.MeshBasicMaterial({ color: 0xf0acff }));
    for (let i = 0; i < DROP_LIMIT; i++) {
      const supply = cargo.clone(),
        pad = halo.clone();
      group.add(supply, pad);
      this.bottles.push(supply);
      this.pads.push(pad);
    }
  }

  draw(drops: readonly BottleDrop[], reduced: boolean) {
    this.drone.visible = false;
    for (let i = 0; i < DROP_LIMIT; i++) {
      const cargo = this.bottles[i],
        pad = this.pads[i],
        drop = drops[i];
      cargo.visible = pad.visible = !!drop;
      if (!drop) continue;
      const { x, z, age, side } = drop;
      const approach = 1 - smooth(0, RELEASE_AT, age);
      const leave = smooth(RELEASE_AT, LANDED_AT + 0.42, age);
      const fall = Math.min(1, Math.max(0, (age - RELEASE_AT) / (LANDED_AT - RELEASE_AT)));
      if (leave < 1) {
        this.drone.visible = true;
        this.drone.position.set(x + (approach - leave) * 12 * side, 3.25 + 2 * leave, z - 2 * leave);
        this.drone.rotation.z = side * (approach + leave) * 0.2;
        if (!reduced) for (const rotor of this.rotors) rotor.rotation.y = age * 32;
      }
      pad.position.set(x, 0.095, z);
      const lift = reduced || fall < 1 ? 0 : 0.06 * Math.sin(age * 4);
      cargo.position.set(x + approach * 12 * side, 0.14 + 1.53 * (1 - fall * fall) + lift, z);
      cargo.rotation.x = fall * -0.68;
    }
  }
}

export class AirDropView {
  readonly group = new T.Group();
  private readonly brush = new T.Object3D();
  private readonly color = new T.Color();
  private readonly drone = (() => {
    const model = sculpt(carrier);
    return batch(model.geometry, model.material, MAX_DROPS);
  })();
  private readonly scar = batch(pavementScar(), flat, SCARS);
  private readonly ring = batch(
    groundRing(0.92, 1, 44),
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false }),
    SCARS,
  );
  private readonly hull = (() => {
    const model = sculpt(machines.courier);
    return batch(model.geometry, model.material, MAX_DROPS * 5);
  })();
  private readonly rocks = batch(
    new T.IcosahedronGeometry(0.63, 0),
    new T.MeshLambertMaterial({ flatShading: true }),
    MAX_CHIPS,
  );
  private readonly smoke = batch(
    new T.IcosahedronGeometry(0.62, 0),
    new T.MeshLambertMaterial({ transparent: true, opacity: 0.36, depthWrite: false }),
    SCARS * 12,
  );
  private readonly batches = [this.drone, this.scar, this.ring, this.hull, this.rocks, this.smoke];
  private readonly hits = Array.from({ length: SCARS }, () => ({
    x: 0,
    z: 0,
    age: 99,
    angle: 0,
    detail: 1,
  }));
  private readonly chips = Array.from({ length: MAX_CHIPS }, fragment);
  private serial = 0;
  private cursor = 0;
  constructor() {
    this.batches.forEach((batch, i) => {
      batch.name = ['airdrop-carriers', 'cracks', 'shock-ring', 'falling-couriers', 'rubble', 'dust'][i];
    });
    this.group.add(...this.batches);
    this.ring.renderOrder = 3;
    this.smoke.renderOrder = 4;
    this.group.visible = false;
  }
  clear() {
    for (const h of this.hits) h.age = 99;
    for (const c of this.chips) c.age = 99;
    this.group.visible = false;
    for (const mesh of this.batches) mesh.count = 0;
  }
  private put(
    mesh: T.InstancedMesh,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    angle = 0,
    tilt = 0,
    tint?: number,
  ) {
    this.brush.position.set(x, y, z);
    this.brush.rotation.set(tilt, angle, tilt * 0.61);
    this.brush.scale.set(w, h, d);
    this.brush.updateMatrix();
    const i = mesh.count++;
    mesh.setMatrixAt(i, this.brush.matrix);
    if (tint !== undefined) mesh.setColorAt(i, this.color.setHex(tint));
  }
  private land(at: Point, reduced: boolean, detail: number) {
    const hit = this.hits[this.serial++ % SCARS];
    hit.x = at.x;
    hit.z = at.z;
    hit.age = 0;
    hit.angle = this.serial * 2.39;
    hit.detail = detail;
    if (reduced) return;
    let seed = (this.serial * 149 + 733) >>> 0;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const n = Math.round(9 + 20 * detail);
    for (let i = 0; i < n; i++) {
      const c = this.chips[this.cursor++ % MAX_CHIPS],
        a = (TAU * (i + rand())) / n;
      const speed = 1.3 + rand() * 2.9,
        r = 0.14 + rand() * 0.68;
      c.x = at.x + Math.cos(a) * r;
      c.z = at.z + Math.sin(a) * r;
      c.y = 0.09;
      c.vx = Math.cos(a) * speed;
      c.vz = Math.sin(a) * speed;
      c.vy = 2.2 + rand() * 4.6;
      c.age = 0;
      c.spin = 3 + rand() * 8;
      c.size = 0.09 + rand() * 0.18;
      c.tint = rubble[i % rubble.length];
    }
  }
  draw(
    drops: readonly AirDrop[] | undefined,
    events: readonly GameEvent[],
    dt: number,
    reduced: boolean,
    detail: number,
  ) {
    if (!this.group.visible && !drops?.length && !events.some((e) => e.kind === 'airdrop')) return;
    for (const mesh of this.batches) mesh.count = 0;
    const step = Math.min(dt, 0.1);
    for (const h of this.hits) h.age += dt;
    for (const e of events) if (e.kind === 'airdrop') this.land(e.at, reduced, detail);
    if (drops)
      for (let d = 0; d < Math.min(drops.length, MAX_DROPS); d++) {
        const drop = drops[d];
        const progress = 1 - T.MathUtils.clamp(drop.remaining / drop.duration, 0, 1);
        // Crossing the locked target at release makes the aircraft itself the warning.
        const side = drop.id % 2 ? 1 : -1;
        const along = reduced ? 0 : (progress - RELEASE) * 13.2;
        const exit = reduced ? 0 : T.MathUtils.smoothstep(progress, 0.84, 1);
        const angle = side * Math.PI * 0.43;
        const dx = Math.sin(angle),
          dz = Math.cos(angle);
        const altitude = ALTITUDE + exit * 1.35;
        const bank = reduced ? 0 : Math.sin(progress * Math.PI * 2) * 0.075;
        this.put(
          this.drone,
          drop.x + dx * (along + exit * 2.6),
          altitude,
          drop.z + dz * (along + exit * 2.6),
          1,
          1,
          1,
          angle,
          bank,
        );
        if (!reduced && progress >= RELEASE) {
          const fall = (progress - RELEASE) / (1 - RELEASE);
          const spread = 1 - (1 - fall) ** 2;
          for (let i = 0; i < 5; i++) {
            const site = drop.sites[i];
            if (!site) continue;
            const a = Math.atan2(drop.x - site.x, drop.z - site.z);
            const staged = (i - 2) * 0.245;
            const y = (ALTITUDE - 0.64) * (1 - fall * fall);
            this.put(
              this.hull,
              T.MathUtils.lerp(drop.x + dz * staged, site.x, spread),
              y + 0.027,
              T.MathUtils.lerp(drop.z - dx * staged, site.z, spread),
              SMALL,
              SMALL,
              SMALL,
              a,
            );
          }
        }
      }
    for (const h of this.hits) {
      if (h.age >= 8) continue;
      const fade = Math.min(1, 8 - h.age);
      this.put(this.scar, h.x, 0.048, h.z, fade, 1, fade, h.angle);
      if (reduced) continue;
      if (h.age < 0.35) {
        const p = h.age / 0.35,
          r = 0.56 + 2.55 * (1 - (1 - p) ** 2);
        this.put(this.ring, h.x, 0.078, h.z, r, 1, r, 0, 0, 0xc0ad8e);
      }
      if (h.age < 0.68) {
        const p = h.age / 0.68,
          count = 4 + Math.floor(h.detail * 8);
        for (let i = 0; i < count; i++) {
          const a = h.angle + (TAU * i) / count,
            r = 0.48 + 1.62 * (1 - (1 - p) ** 2),
            s = (0.24 + Math.sin(p * Math.PI) * 0.44) * (1 - p * p);
          this.put(
            this.smoke,
            h.x + Math.cos(a) * r,
            0.13 + p * 0.6,
            h.z + Math.sin(a) * r,
            s * 1.7,
            s,
            s * 1.33,
            a,
            p * 0.75,
            0xcab9a5,
          );
        }
      }
    }
    for (const c of this.chips) {
      if (c.age >= 2.15) continue;
      if (reduced) {
        c.age = 99;
        continue;
      }
      c.age += dt;
      c.vy -= 13.8 * step;
      c.x += c.vx * step;
      c.z += c.vz * step;
      c.y += c.vy * step;
      const floor = c.size * 0.34 + 0.035;
      if (c.y <= floor) {
        c.y = floor;
        c.vy = c.vy < -0.7 ? -c.vy * 0.44 : 0;
        c.vx *= 0.66;
        c.vz *= 0.66;
        c.spin *= 0.82;
      }
      const s = c.size * Math.min(1, Math.max(0, (2.15 - c.age) * 3));
      this.put(
        this.rocks,
        c.x,
        c.y,
        c.z,
        s * 1.7,
        s * 0.79,
        s * 1.15,
        c.age * c.spin * 0.64,
        c.age * c.spin,
        c.tint,
      );
    }
    this.group.visible = false;
    for (const mesh of this.batches)
      if (mesh.count) {
        this.group.visible = true;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
  }
}
