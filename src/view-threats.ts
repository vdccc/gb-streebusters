import * as T from 'three';
import type { Enemy, FlameJet, ThreatBolt, GameView } from './model';
import type { Device, Footprint } from './expansion/contracts';
import { GroundBatch, groundRing, ink, paper, gold } from './view-craft';
import {
  flameRadius,
  HAULER_NOZZLE,
  MAX_THREAT_BOLTS,
  MAX_THREAT_LANES,
  THREAT_COMMIT,
} from './threats';

const DASHES = 4;
const JET_PARTS = 18;
const MASK_PARTS = 48;
const NOZZLE_Y = 0.6;

/** The warning draws the same terrain-clipped rails the simulated bolts will follow. */
export class ThreatView {
  readonly group = new T.Group();
  private readonly matrix = new T.Object3D();
  private readonly box = new T.BoxGeometry(1, 1, 1);
  private readonly warming = new T.Color(0xffae63);
  private readonly ready = new T.Color(0xffe6a8);
  private readonly rail = this.batch(this.box, 0x632625, MAX_THREAT_LANES * DASHES);
  private readonly charge = this.batch(this.box, 0xffae63, MAX_THREAT_LANES * DASHES);
  private readonly hostileTrail = new T.Color(0xff653b);
  private readonly returnedTrail = new T.Color(0x43faff);
  private readonly trail = this.batch(this.box, 0xffffff, MAX_THREAT_BOLTS);
  private readonly core = this.batch(new T.SphereGeometry(1, 8, 6), 0xffefac, MAX_THREAT_BOLTS);

  private readonly puff = new T.SphereGeometry(0.5, 9, 6);
  private readonly plume = this.batch(this.puff, 0xffffff, MASK_PARTS, 0.88);
  private readonly hotCore = this.batch(this.puff, 0xffffff, MASK_PARTS);
  private readonly smoke = this.batch(this.puff, 0xffffff, MASK_PARTS, 0.35);
  private readonly tongues = this.batch(new T.OctahedronGeometry(0.5), 0xffffff, MASK_PARTS * 2, 0.84);
  private readonly sparks = this.batch(this.puff, 0xffe690, MASK_PARTS);
  private readonly gold = new T.Color(0xffad21);
  private readonly steam = this.batch(this.puff, 0xcdf5ff, 5, 0.56);
  private readonly inner = new T.Color(0xfff6b2);
  private readonly outer = new T.Color(0xff450b);
  private readonly soot = new T.Color(0x584e4c);
  private readonly tint = new T.Color();
  private readonly pilot = this.batch(new T.SphereGeometry(1, 8, 6), 0xff9f36, 1);

  constructor() {
    this.group.name = 'Machine pressure patterns';
    this.group.visible = false;
  }

  private batch(geo: T.BufferGeometry, color: number, capacity: number, opacity = 1) {
    const mesh = new T.InstancedMesh(
      geo,
      new T.MeshBasicMaterial({ color, opacity, transparent: opacity < 1, depthWrite: opacity === 1 }),
      capacity,
    );
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  draw(
    enemies: readonly Enemy[],
    bolts: readonly ThreatBolt[] | undefined,
    reduced: boolean,
    jet?: FlameJet,
  ) {
    const unit = enemies.find((enemy) => enemy.hp > 0 && enemy.threat);
    const fan = unit?.threat;
    const live = bolts?.length ?? 0;
    this.group.visible = !!fan || live > 0 || !!jet;
    this.pilot.count = this.plume.count = this.hotCore.count = this.smoke.count = this.steam.count = 0;
    this.tongues.count = this.sparks.count = 0;
    if (jet) this.drawJet(jet, reduced);
    this.rail.count = this.charge.count = 0;
    this.core.count = this.trail.count = live;
    if (fan) {
      const loaded = reduced ? 0.85 : 1 - unit.windup / fan.duration;
      if (unit.kind === 'sludge') {
        const { dx, dz } = fan.rays[0];
        const radius = 0.09 + loaded * 0.088;
        this.place(
          this.pilot,
          this.pilot.count++,
          fan.from.x + dx * HAULER_NOZZLE,
          NOZZLE_Y,
          fan.from.z + dz * HAULER_NOZZLE,
          radius,
          radius,
          0,
          radius,
        );
        this.pilot.instanceMatrix.needsUpdate = true;
      }
      const locked = unit.windup <= THREAT_COMMIT;
      (this.charge.material as T.MeshBasicMaterial).color.copy(locked ? this.ready : this.warming);
      for (const { dx, dz, length } of fan.rays) {
        const usable = length - 0.42;
        if (usable < 0.16) continue;
        const yaw = Math.atan2(dx, dz);
        if (locked) {
          const x = fan.from.x + dx * length;
          const z = fan.from.z + dz * length;
          this.lockedStripe(x, z, dx, dz, usable, yaw);
          const fork = Math.min(0.52, usable * 0.45);
          for (let side = -1; side <= 1; side += 2) {
            const angle = yaw + side * 0.61;
            this.lockedStripe(x, z, Math.sin(angle), Math.cos(angle), fork, angle);
          }
          continue;
        }
        for (let dash = 0; dash < DASHES; dash++) {
          const at = 0.42 + (usable * (dash + 0.44)) / DASHES;
          const x = fan.from.x + dx * at;
          const z = fan.from.z + dz * at;
          const stripe = (usable * 0.81) / DASHES;
          const width = 0.12 + 0.09 * loaded;
          this.place(this.rail, this.rail.count++, x, 0.081, z, width, stripe, yaw, 0.018);
          this.place(
            this.charge,
            this.charge.count++,
            x,
            0.098,
            z,
            width * 0.52,
            stripe * 0.96,
            yaw,
            0.016,
          );
        }
      }
      this.rail.instanceMatrix.needsUpdate = this.charge.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < live; i++) {
      const { x, z, dx, dz, returned } = bolts![i];
      this.trail.setColorAt(i, returned ? this.returnedTrail : this.hostileTrail);
      const yaw = Math.atan2(dx, dz);
      this.place(
        this.trail,
        i,
        x - dx * 0.24,
        0.23,
        z - dz * 0.24,
        0.16,
        reduced ? 0.3 : 0.53,
        yaw,
        0.065,
      );
      this.place(this.core, i, x, 0.27, z, 0.13, 0.2, yaw, 0.11);
    }
    if (live) {
      this.trail.instanceColor!.needsUpdate = true;
      this.core.instanceMatrix.needsUpdate = this.trail.instanceMatrix.needsUpdate = true;
    }
  }

  private lockedStripe(x: number, z: number, dx: number, dz: number, span: number, yaw: number) {
    // Work back from the clipped tip so even a short lane ends exactly at cover.
    x -= (dx * span) / 2;
    z -= (dz * span) / 2;
    this.place(this.rail, this.rail.count++, x, 0.081, z, 0.19, span, yaw, 0.018);
    this.place(this.charge, this.charge.count++, x, 0.098, z, 0.105, span, yaw, 0.016);
  }

  private drawJet(jet: FlameJet, reduced: boolean) {
    const length = jet.length - HAULER_NOZZLE;
    const yaw = Math.atan2(jet.dx, jet.dz);
    const scale = jet.scale ?? 1;
    const mask = scale > 1;
    const count = Math.min(
      mask ? MASK_PARTS : JET_PARTS,
      Math.ceil((Math.max(0, length) * JET_PARTS) / 7.31),
    );
    const segment = length / Math.max(1, count);
    for (let i = 0; i < count; i++) {
      const travel = segment * (i + 0.5);
      const at = HAULER_NOZZLE + travel;
      const cool = T.MathUtils.smoothstep(travel / scale, 4.1, 7.31);
      const phase = reduced ? 0 : Math.sin(jet.age * 38 - i * (mask ? 0.73 : 1.77));
      const width = flameRadius(at, scale) * 2 * (1 + phase * 0.12);
      const swirl = phase * width * 0.14;
      const x = jet.x + jet.dx * at + jet.dz * swirl;
      const z = jet.z + jet.dz * at - jet.dx * swirl;
      const height =
        jet.height === undefined
          ? NOZZLE_Y + travel * (0.03 + cool * 0.065)
          : T.MathUtils.lerp(jet.height, NOZZLE_Y, Math.min(1, travel / 4));
      const span = segment * (i === 0 || i === count - 1 ? 1 : 1.72);
      if (mask && cool < 0.95) {
        const time = reduced ? 0 : jet.age;
        const wave = time * 22 - travel * 2.5;
        for (const sign of [-1, 1]) {
          const ripple = Math.sin(wave + sign * i * 0.31);
          const offset = sign * width * (0.32 + ripple * 0.19);
          const tint = this.tint.copy(this.gold).lerp(this.outer, 0.48 + 0.48 * ripple);
          this.tongues.setColorAt(this.tongues.count, tint);
          this.place(
            this.tongues,
            this.tongues.count++,
            x + jet.dz * offset,
            height + width * 0.18,
            z - jet.dx * offset,
            width * 0.54,
            Math.min(2.8 + ripple, travel * 2, (length - travel) * 2),
            yaw + sign * (0.21 + ripple * 0.17),
            width * 0.45,
          );
        }
        const spark = (i * 0.618 + time * 2) % 1;
        const drift = (i % 2 ? 1 : -1) * width * (0.42 + spark * 0.29);
        this.place(
          this.sparks,
          this.sparks.count++,
          x + jet.dz * drift,
          height + width * (0.31 + spark * 0.5),
          z - jet.dx * drift,
          0.095,
          0.18 + spark * 0.33,
          yaw,
          0.09,
        );
      }
      if (cool < 0.95) {
        this.plume.setColorAt(this.plume.count, this.tint.copy(this.outer).lerp(this.soot, cool));
        this.place(this.plume, this.plume.count++, x, height, z, width, span, yaw, width * 0.74);
      }
      if (cool < 0.64) {
        const heat = mask ? 0.95 - cool * 0.6 : Math.max(0.15, 1 - travel / 6);
        this.hotCore.setColorAt(
          this.hotCore.count,
          this.tint.copy(this.inner).lerp(this.outer, 1 - heat),
        );
        this.place(
          this.hotCore,
          this.hotCore.count++,
          x,
          height + (mask ? width * 0.3 : 0),
          z,
          width * heat * 0.73,
          span,
          yaw,
          width * 0.49 * heat,
        );
      }
      if (cool > 0) {
        this.smoke.setColorAt(this.smoke.count, this.tint.copy(this.outer).lerp(this.soot, cool));
        this.place(
          this.smoke,
          this.smoke.count++,
          x,
          height + cool * 0.39,
          z,
          width * (0.65 + cool * 0.68),
          span * 1.15,
          yaw,
          width * cool,
        );
      }
    }
    if (jet.clash !== undefined)
      for (let i = 0; i < (reduced ? 2 : 5); i++) {
        const turn = i * 2.4 + (reduced ? 0 : jet.age * 16);
        const scale = 0.23 + i * 0.082;
        this.place(
          this.steam,
          this.steam.count++,
          jet.x + jet.dx * jet.clash + Math.cos(turn) * scale * 0.65,
          NOZZLE_Y + 0.14 + i * 0.15,
          jet.z + jet.dz * jet.clash + Math.sin(turn) * scale * 0.65,
          scale,
          scale,
          turn,
          scale * 0.78,
        );
      }
    for (const mesh of [this.plume, this.hotCore, this.smoke, this.steam, this.tongues, this.sparks]) {
      if (!mesh.count) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  hide() {
    this.group.visible = false;
  }

  private place(
    mesh: T.InstancedMesh,
    index: number,
    x: number,
    y: number,
    z: number,
    width: number,
    length: number,
    yaw: number,
    height: number,
  ) {
    this.matrix.position.set(x, y, z);
    this.matrix.rotation.y = yaw;
    this.matrix.scale.set(width, height, length);
    this.matrix.updateMatrix();
    mesh.setMatrixAt(index, this.matrix.matrix);
  }
}

// Keep the one-fan threat rack independent of simultaneous machine commitments.
// Allocate pages on demand: every live cable link, jaw and beat gets a slot.
class WarningLayer {
  private readonly pages: GroundBatch[] = [];
  private count = 0;
  constructor(
    private group: T.Group,
    private name: string,
    private geometry: T.BufferGeometry,
    private opacity = 1,
  ) {}
  put(x: number, y: number, z: number, w: number, d: number, tint: number, yaw = 0, height = 0.035) {
    const index = this.count++ % 128;
    const page = Math.floor((this.count - 1) / 128);
    if (!this.pages[page]) {
      const batch = new GroundBatch(128, this.opacity, this.opacity === 1 ? 6 : 5, this.geometry);
      this.pages.push(batch);
      batch.mesh.name = this.name;
      this.group.add(batch.mesh);
    }
    this.pages[page].at(index, x, y, z, w, d, tint, yaw, height);
  }
  finish() {
    for (const page of this.pages) {
      const used = Math.min(this.count, 128);
      if (used || page.mesh.count) page.show(used);
      this.count -= used;
    }
  }
}

const warningBox = new T.BoxGeometry(1, 1, 1);
const warningDisk = groundRing(0, 0.5, 32);
const warningRing = groundRing(0.449, 0.5, 32);
const warningRoll = new T.CylinderGeometry(0.5, 0.5, 1, 14);
const siege = 0xff794a;
const support = 0xd89aff;

export class MachineWarnings {
  readonly group = new T.Group();
  private readonly rails = new WarningLayer(this.group, 'machine-rails', warningBox);
  private readonly rims = new WarningLayer(this.group, 'machine-rims', warningRing);
  private readonly disks = new WarningLayer(this.group, 'machine-disks', warningDisk, 0.35);
  private readonly zones = new WarningLayer(this.group, 'machine-zones', warningBox, 0.32);
  private readonly drums = new WarningLayer(this.group, 'machine-devices', warningRoll);

  draw(game: Pick<GameView, 'intents' | 'effects' | 'devices'>) {
    if (game.intents) this.paint(game.intents, false);
    if (game.effects) this.paint(game.effects, true);
    if (game.devices)
      for (const device of game.devices) {
        if (device.hp > 0 && device.remaining > 0) this.device(device);
      }
    this.rails.finish();
    this.rims.finish();
    this.disks.finish();
    this.zones.finish();
    this.drums.finish();
  }

  private paint(marks: readonly Footprint[], active: boolean) {
    for (const m of marks) {
      if (m.remaining <= 0 || (m.source[0] !== 'A' && m.source[0] !== 'S')) continue;
      const tint = m.source[0] === 'S' ? support : active ? siege : gold;
      if (m.shape === 'line') this.lane(m, tint, active);
      else if (m.shape === 'box') this.square(m, tint);
      else this.radial(m, tint);
    }
  }

  private radial(m: Footprint, tint: number) {
    const { x, z, radius: r } = m;
    if (r <= 0) return;
    if (m.shape === 'disk') this.disks.put(x, 0.105, z, 2 * r, 2 * r, tint);
    this.rims.put(x, 0.112, z, 2 * r, 2 * r, ink);
    this.rims.put(x, 0.117, z, 1.9 * r, 1.9 * r, tint);
    const theta = (2 * Math.PI * m.remaining) / m.duration;
    this.rails.put(x + r * Math.sin(theta), 0.15, z + r * Math.cos(theta), 0.14, 0.24, paper, theta);
  }

  private square({ x, z, radius: r }: Footprint, tint: number) {
    this.zones.put(x, 0.095, z, r * 2, r * 2, tint);
    for (let side = -1; side <= 1; side += 2) {
      this.rails.put(x + side * r, 0.135, z, 0.086, 2 * r, tint);
      this.rails.put(x, 0.135, z + side * r, 2 * r, 0.086, tint);
      // Property footprint remains readable above a solid roof.
      if (r > 1) this.rails.put(x + side * r, 0.82, z, 0.09, 0.09, tint, 0, 1.6);
    }
  }

  private lane(m: Footprint, tint: number, active: boolean) {
    const dx = m.end.x - m.x,
      dz = m.end.z - m.z;
    const length = Math.hypot(dx, dz);
    if (!length) return this.radial(m, tint);
    const x = m.x + dx / 2,
      z = m.z + dz / 2,
      yaw = Math.atan2(dx, dz);
    const r = m.radius;
    const screen = active && m.source === 'S08';
    const cable = m.source === 'S09' || m.source === 'S04' || m.source === 'S05';
    const y = cable ? 0.53 : 0.14;
    this.zones.put(x, screen ? 0.55 : 0.09, z, r * 2, length, tint, yaw, screen ? 1 : 0.02);
    const w = Math.min(r, 0.08);
    for (let side = -1; side <= 1; side += 2) {
      const shift = (side * (r - w / 2)) / length;
      this.rails.put(x + dz * shift, y, z - dx * shift, w, length, tint, yaw);
      if (screen) this.rails.put(x + dz * shift, 1.05, z - dx * shift, w, length, paper, yaw);
    }
    const fraction = active ? 0.75 : 1 - m.remaining / m.duration;
    const sign = m.source === 'S09' ? -1 : 1;
    const at = sign > 0 ? fraction : 1 - fraction;
    const size = Math.min(0.27, length * 0.32);
    for (let side = -1; side <= 1; side += 2) {
      const shift = (side * size * 0.29) / length;
      this.rails.put(
        m.x + dx * at + dz * shift,
        y + 0.04,
        m.z + dz * at - dx * shift,
        0.084,
        size,
        paper,
        yaw - side * sign * 0.62,
      );
    }
  }

  private device(d: Device) {
    const { x, z, radius: r, source } = d;
    if (source[0] !== 'S' && source[0] !== 'A') return;
    const tint = source[0] === 'A' ? siege : support;
    this.rims.put(x, 0.16, z, 2 * r, 2 * r, paper);
    switch (source) {
      case 'A12':
        this.disks.put(x, 0.13, z, 2 * r, 2 * r, siege);
        break;
      case 'A14':
        this.rails.put(x, 0.26, z, 1.6 * r, 1.6 * r, gold, 0, 0.49);
        this.rails.put(x, 0.26, z, 0.085, 1.63 * r, ink, 0, 0.51);
        this.rails.put(x, 0.26, z, 1.63 * r, 0.085, ink, 0, 0.51);
        break;
      case 'A13':
        this.rails.put(x, 0.28, z, 0.19, 2 * r, ink, 0, 0.46);
        for (let side = -1; side <= 1; side += 2)
          this.rails.put(x, 0.39, z + side * r, 1.5 * r, 0.14, siege, 0, 0.31);
        break;
      case 'S10':
        for (let side = -1; side <= 1; side += 2)
          this.rails.put(x + side * r, 0.48, z, 0.13, 0.18, tint, 0, 0.95);
        this.rails.put(x, 1, z, 2 * r + 0.13, 0.18, gold, 0, 0.15);
        break;
      case 'S01':
      case 'S15':
        this.rails.put(x, 0.24, z, r * 1.95, r * 1.95, tint, 0, 0.36);
        this.rails.put(x, 0.44, z, r * 1.95, 0.11, ink);
        break;
      case 'A15':
        this.rails.put(x, r, z, 1.5 * r, 0.77 * r, ink, 0, 2 * r);
        this.rails.put(x, r, z, 0.19, 0.82 * r, gold, 0, 1.95 * r);
        break;
      default: {
        const height = source === 'A10' ? 0.16 : 0.71;
        this.drums.put(x, height * 0.5, z, 1.7 * r, 1.7 * r, ink, 0, height);
        this.drums.put(x, height, z, 1.8 * r, 1.8 * r, tint, 0, 0.09);
        this.rails.put(x, height + 0.067, z, r, 0.082, paper);
      }
    }
  }
}
