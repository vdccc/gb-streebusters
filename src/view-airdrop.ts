import * as T from 'three';
import type { AirDrop, GameEvent, Point } from './model';
import { groundRing, sculpt } from './view-craft';
import { machines } from './view-models';

const TAU = Math.PI * 2;
const SCARS = 4;
const MAX_CHIPS = 80;
const MAX_DROPS = 2;
const SMALL = 0.76;
const ink = 0x29272b;
const rubble = [0x454451, 0x776b62, 0x918479, 0xa59581];
const flat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });

// Build crisp silhouettes in world units instead of one-pixel lines that disappear in the map view.
function pavementArt(kind: 'warning' | 'scar') {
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
  if (kind === 'warning') {
    for (let i = 0; i < 40; i++) {
      const a = (i * TAU) / 40,
        b = a + TAU / 40;
      strip(
        1.48 * Math.cos(a),
        1.48 * Math.sin(a),
        1.48 * Math.cos(b),
        1.48 * Math.sin(b),
        0.1,
        0.1,
        ink,
      );
      strip(
        1.51 * Math.cos(a),
        1.51 * Math.sin(a),
        1.51 * Math.cos(b),
        1.51 * Math.sin(b),
        0.046,
        0.046,
        i % 4 < 3 ? 0xff7346 : 0xffe6aa,
      );
    }
    for (let i = 0; i < 8; i++) {
      const a = (TAU * i) / 8;
      for (const s of [-1, 1])
        strip(
          1.83 * Math.cos(a + s * 0.105),
          1.83 * Math.sin(a + s * 0.105),
          1.63 * Math.cos(a),
          1.63 * Math.sin(a),
          0.045,
          0.05,
          0xffd88a,
        );
    }
  } else {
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
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  return geo;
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

export class AirDropView {
  readonly group = new T.Group();
  private readonly brush = new T.Object3D();
  private readonly color = new T.Color();
  private readonly warn = batch(pavementArt('warning'), flat, MAX_DROPS);
  private readonly scar = batch(pavementArt('scar'), flat, SCARS);
  private readonly ring = batch(
    groundRing(0.92, 1, 44),
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false }),
    SCARS + MAX_DROPS,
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
  private readonly batches = [this.warn, this.scar, this.ring, this.hull, this.rocks, this.smoke];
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
      batch.name = ['warning', 'cracks', 'shock-ring', 'falling-couriers', 'rubble', 'dust'][i];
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
        const drop = drops[d],
          left = T.MathUtils.clamp(drop.remaining / drop.duration, 0, 1);
        this.put(this.warn, drop.x, 0.072, drop.z, 1, 1, 1);
        const dial = 0.3 + left * 1.1;
        this.put(this.ring, drop.x, 0.081, drop.z, dial, 1, dial, 0, 0, 0xffe7a5);
        if (!reduced)
          for (let i = 0; i < 5; i++) {
            const site = drop.sites[i];
            if (!site) continue;
            const a = Math.atan2(drop.x - site.x, drop.z - site.z);
            const y = left * (2 - left) * (5.7 + i * 0.16);
            this.put(this.hull, site.x, y + 0.027, site.z, SMALL, SMALL, SMALL, a);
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
