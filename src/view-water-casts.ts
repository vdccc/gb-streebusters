import * as T from 'three';
import type { Footprint } from './expansion/contracts';
import type { GameView, Point } from './model';
import { blue, gold, groundRing, water } from './view-craft';

const foam = 0xc8f6ff;
const mint = 0x8dffe7;
const blocked = 0xff803e;
const paint = new T.MeshBasicMaterial();
const block = new T.BoxGeometry();
const band = groundRing(0.81, 1, 24);
const bead = new T.IcosahedronGeometry(1, 1);

function pool(name: string, geometry: T.BufferGeometry, capacity: number) {
  const mesh = new T.InstancedMesh(geometry, paint, capacity);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.visible = false;
  mesh.count = 0;
  return mesh;
}

/** No retained trails. The simulation owns every endpoint and clock, including after a swap. */
export class CastEffects {
  private readonly rails = pool('Fitting paths', block, 512);
  private readonly rings = pool('Fitting radii', band, 96);
  private readonly beads = pool('Fitting charges', bead, 128);
  private readonly meshes = [this.rails, this.rings, this.beads];
  private readonly pose = new T.Object3D();
  private readonly ink = new T.Color();

  constructor(group: T.Group) {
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
    if (mesh.count === mesh.instanceMatrix.count) return;
    this.pose.position.set(x, y, z);
    this.pose.rotation.y = yaw;
    this.pose.scale.set(w, h, d);
    this.pose.updateMatrix();
    mesh.setMatrixAt(mesh.count, this.pose.matrix);
    mesh.setColorAt(mesh.count++, this.ink.setHex(color));
  }

  private ring(at: Point, radius: number, color: number, y = 0.135) {
    this.put(this.rings, color, at.x, y, at.z, radius, 1, radius);
  }

  private bar(from: Point, end: Point, y: number, w: number, h: number, color: number, portion = 1) {
    const dx = end.x - from.x,
      dz = end.z - from.z;
    const length = Math.hypot(dx, dz) * portion;
    if (!length) return;
    this.put(
      this.rails,
      color,
      from.x + (dx * portion) / 2,
      y,
      from.z + (dz * portion) / 2,
      w,
      h,
      length,
      Math.atan2(dx, dz),
    );
  }

  private gap(mark: Footprint) {
    const dx = mark.end.x - mark.x,
      dz = mark.end.z - mark.z;
    const length = Math.hypot(dx, dz);
    const count = Math.min(32, Math.ceil(length / 0.55));
    const yaw = Math.atan2(dx, dz);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      this.put(
        this.rails,
        0x93abba,
        mark.x + dx * t,
        0.13,
        mark.z + dz * t,
        0.075,
        0.05,
        (length * 0.48) / count,
        yaw,
      );
    }
  }

  private path(m: Footprint) {
    const { source, id, end, radius } = m;
    const life = m.remaining / m.duration;
    switch (source) {
      case 'M01':
      case 'M05':
        return this.gap(m);
      case 'W01':
      case 'W02': {
        const ridge = source === 'W02';
        this.bar(m, end, 0.14, 0.16, ridge ? 0.25 : 0.12, ridge ? blue : water);
        this.bar(m, end, ridge ? 0.29 : 0.23, 0.095, 0.06, foam, life);
        for (const tip of [m, end])
          this.put(this.beads, ridge ? gold : foam, tip.x, 0.18, tip.z, 0.12, 0.17, 0.12);
        return;
      }
      case 'W08': {
        if (id === 2) {
          this.put(this.rails, blue, m.x, 0.37, m.z, 0.22, 0.71, 0.22);
          this.put(this.rails, gold, m.x, 0.68, m.z, 0.45, 0.12, 0.45);
          this.ring(m, 0.37, foam);
          this.bar(m, end, 0.67, 0.15, 0.13, water);
        } else {
          this.bar(m, end, 0.16, 0.085, 0.085, id < 0 ? blocked : mint);
          if (id < 0) this.ring(end, 0.32, blocked, 0.26);
        }
        return;
      }
      case 'W09':
        if (id === 1) {
          this.bar(m, end, 0.4, 0.1, 0.76, water);
          this.bar(m, end, 0.8, 0.13, 0.06, foam);
          return;
        }
        break;
      case 'W10':
        this.bar(m, end, 0.074, 2 * radius, 0.02, blue);
        this.bar(m, end, 0.092, 2 * radius * life, 0.016, water);
        return;
      case 'W11':
        if (m.target !== undefined) {
          this.ring(m, 0.42, gold);
          this.ring(end, 0.42, gold);
          this.bar(m, end, 0.44, 0.075, 0.075, mint);
          return;
        }
    }
    const linked = source[0] === 'M';
    const width = linked ? 0.105 : Math.max(0.09, radius * 1.35);
    this.bar(m, end, 0.46, width, width, linked ? gold : water);
    this.bar(m, end, 0.47 + width * 0.5, width * 0.47, 0.035, foam, life);
    this.put(this.beads, linked ? mint : foam, end.x, 0.46, end.z, width, 0.15, width);
  }

  private charge(m: Footprint, game: GameView) {
    const { source, radius: r, x, z } = m;
    if (source[0] === 'M') {
      const at = game.player;
      this.ring(at, r, source === 'M19' ? gold : source === 'M20' ? water : mint);
      const remaining = m.remaining / m.duration;
      this.put(
        this.rails,
        foam,
        at.x - r * (1 - remaining) * 0.5,
        0.18,
        at.z + r,
        r * remaining,
        0.08,
        0.08,
      );
      return;
    }
    if (source === 'W12') {
      this.ring(m, r, mint);
      this.put(this.beads, water, x, 0.32, z, 0.21, 0.26, 0.18);
      this.put(this.rails, gold, x, 0.54, z, 0.23, 0.09, 0.16);
      return;
    }
    if (source === 'W11' || (source === 'W06' && m.shape === 'ring')) return this.ring(m, r, gold);
    if (source === 'W06' && m.duration > 1) return this.ring(m, r, foam, 0.24);
    const drum = source === 'W03';
    const y = m.target === undefined ? 0.43 : 1.26;
    this.put(this.beads, water, x, y, z, r, drum ? 0.19 : r, r);
    if (m.shape === 'ring' || m.target !== undefined)
      this.ring(m, r + 0.05, m.target === undefined ? foam : gold, y + 0.025);
    if (source === 'W05') {
      const yaw = Math.atan2(m.end.x - x, m.end.z - z);
      this.put(this.rails, mint, x, y + r, z, 0.08, 0.05, r * 2, yaw);
      this.put(this.beads, foam, x + r * Math.sin(yaw), y + r, z + r * Math.cos(yaw), 0.09, 0.09, 0.09);
    }
  }

  draw(game: GameView) {
    this.clear();
    if (game.phase !== 'combat') return;
    const { player, effects } = game;
    if (player.mutator === 'M04') {
      for (let i = 3; i < player.streamLanes.length; i++) {
        const { from, at } = player.streamLanes[i];
        this.bar(from, at, 0.115, 0.18, 0.13, water);
        this.bar(from, at, 0.19, 0.075, 0.025, foam);
      }
    }
    if (effects)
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
