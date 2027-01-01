import * as T from 'three';
import { MAX_WASP_SHOTS, SALVAGE_CAP, type FieldKit } from './survivors';
import type { Point } from './model';
import type { Footprint } from './expansion/contracts';

const PAINT = {
  xp: new T.Color(0x54f0ca),
  magnet: new T.Color(0xb69aff),
  cache: new T.Color(0xffcb43),
  impeller: new T.Color(0xff732b),
};
const WATER = new T.Color(0x55dafa);
const READY = new T.Color(0x66ffbe);
const FORK = new T.Color(0xdcb0ff);
const BRASS = new T.Color(0xffbf43);
const TIRE = new T.Color(0x263345);

// Each deployed tool owns its world-space position and expiry, including after a swap.
class ToolMarks {
  private readonly paint = new T.MeshBasicMaterial();
  readonly parts = new T.InstancedMesh(new T.BoxGeometry(), this.paint, 512);
  readonly rings = new T.InstancedMesh(
    new T.RingGeometry(0.94, 1, 36).rotateX(-Math.PI / 2),
    this.paint,
    128,
  );
  private readonly pose = new T.Object3D();
  private readonly meshes = [this.parts, this.rings];
  station?: Point;

  constructor() {
    for (const mesh of this.meshes) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.count = 0;
    }
  }

  private put(
    mesh: T.InstancedMesh,
    color: T.Color,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
  ) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    const o = this.pose;
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.rotation.set(0, yaw, 0);
    o.updateMatrix();
    mesh.setMatrixAt(mesh.count, o.matrix);
    mesh.setColorAt(mesh.count++, color);
  }

  private cart(x: number, z: number, rolling: boolean) {
    this.put(this.parts, TIRE, x, 0.17, z, 0.62, 0.12, 0.44);
    this.put(this.parts, WATER, x, 0.36, z, 0.52, 0.31, 0.39);
    this.put(this.parts, rolling ? FORK : BRASS, x, 0.55, z, 0.24, 0.08, 0.23);
    for (let i = -1; i <= 1; i += 2) {
      this.put(this.parts, TIRE, x + i * 0.2, 0.12, z, 0.15, 0.22, 0.52);
      this.put(this.parts, READY, x + i * 0.22, 0.38, z, 0.055, 0.34, 0.43);
    }
  }

  private link(f: Footprint, reduced: boolean) {
    const { x, z, end, source } = f;
    const dx = end.x - x,
      dz = end.z - z;
    const yaw = Math.atan2(-dz, dx),
      length = Math.hypot(dx, dz);
    const mx = x + dx / 2,
      mz = z + dz / 2;
    if (source === 'G09') {
      for (let i = 0; i < 4; i++)
        this.put(
          this.parts,
          i === 3 ? BRASS : READY,
          mx,
          0.18 + i * 0.19,
          mz,
          length,
          0.14,
          f.radius * 2,
          yaw,
        );
      return;
    }
    const color = source === 'G15' || source === 'G18' ? FORK : READY;
    const y = 0.14;
    this.put(this.parts, color, mx, y, mz, length, 0.045, 0.06, yaw);
    const progress = reduced ? 1 : 1 - f.remaining / f.duration;
    if (source === 'G12') {
      this.put(this.parts, TIRE, end.x, 0.54, end.z, 0.05, 1, 0.05);
      this.put(this.parts, BRASS, end.x, 1.08, end.z, 0.4, 0.12, 0.4, Math.PI / 4);
      this.put(this.parts, READY, end.x, 1.18, end.z, 0.24, 0.1, 0.24, Math.PI / 4);
    } else if (source === 'G15') {
      this.station = f;
      this.put(this.parts, FORK, x, 0.68, z, 0.045, 1.25, 0.045);
    } else {
      this.put(this.parts, WATER, x + progress * dx, y + 0.035, z + progress * dz, 0.2, 0.1, 0.19, yaw);
      for (let side = -1; side <= 1; side += 2)
        this.put(
          this.parts,
          color,
          end.x - 0.12 * Math.cos(yaw + side * 0.55),
          y,
          end.z + 0.12 * Math.sin(yaw + side * 0.55),
          0.3,
          0.07,
          0.07,
          yaw + side * 0.55,
        );
    }
  }

  private area(f: Footprint, player: Point) {
    const { source, radius: r } = f;
    if (source === 'G13') {
      const yaw = Math.atan2(f.x - f.end.x, f.z - f.end.z);
      this.put(this.parts, BRASS, f.x, 0.48, f.z, r * 2, r * 2, r * 2, yaw);
      this.put(this.parts, WATER, f.x, 0.48, f.z, r * 2.2, r, r, yaw);
      return;
    }
    const { x, z } = source === 'G16' ? f.end : source === 'G05' || source === 'G06' ? player : f;
    const color = source === 'G16' || source === 'G17' ? FORK : READY;
    const y = source === 'G16' || source === 'G02' ? 1.04 : 0.105;
    this.put(this.rings, color, x, y, z, r, 1, r);
    const stock = f.remaining / f.duration;
    this.put(this.parts, BRASS, x + r * (stock - 1), y + 0.025, z + r, r * 2 * stock, 0.055, 0.09);
    switch (source) {
      case 'G11':
      case 'G17':
      case 'G18':
        this.cart(x, z, source === 'G17');
        break;
      case 'G08':
        this.put(this.parts, FORK, x, 0.48, z, 0.63, 0.36, 0.48);
        this.put(this.parts, TIRE, x, 0.7, z, 0.48, 0.12, 0.35);
        for (let i = -1; i <= 1; i += 2)
          this.put(this.parts, FORK, x + i * 0.22, 0.23, z, 0.13, 0.35, 0.17);
        break;
      case 'G03':
        this.put(this.parts, WATER, x, 0.16, z, 0.56, 0.11, 0.5);
        for (let i = -1; i <= 1; i += 2)
          this.put(this.parts, BRASS, x + i * 0.29, 0.22, z, 0.07, 0.22, 0.55);
        break;
      case 'G14':
        this.put(this.parts, READY, x, 0.17, z + r - 0.35, 0.55, 0.09, 0.13);
        this.put(this.parts, READY, x, 0.17, z + r - 0.35, 0.13, 0.09, 0.55);
        break;
      case 'G02':
      case 'G16':
        for (let i = -1; i <= 1; i += 2) {
          this.put(this.parts, color, x + i * r, y, z, 0.35, 0.055, 0.06);
          this.put(this.parts, color, x, y, z + i * r, 0.06, 0.055, 0.35);
        }
        break;
      default:
        for (let i = -1; i <= 1; i += 2)
          this.put(
            this.parts,
            source === 'G10' ? BRASS : WATER,
            x + i * r,
            0.22,
            z,
            0.13,
            0.21,
            0.6,
            source === 'G05' ? i * 0.6 : 0,
          );
    }
  }

  draw(effects: readonly Footprint[], player: Point, reduced: boolean) {
    this.parts.count = this.rings.count = 0;
    this.station = undefined;
    for (const f of effects) {
      if (!isGearMark(f) || f.remaining <= 0) continue;
      if (f.shape === 'line') this.link(f, reduced);
      else this.area(f, player);
    }
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

// One pooled draw for all salvage, regardless of horde size.
export class FieldKitView {
  readonly group = new T.Group();
  private chips = new T.InstancedMesh(
    new T.OctahedronGeometry(0.2),
    new T.MeshStandardMaterial({ roughness: 0.27, metalness: 0.28, emissive: 0x16312a }),
    SALVAGE_CAP + 1,
  );
  private rotor = new T.Group();
  private tools?: ToolMarks;
  private bell = new T.Mesh(
    new T.RingGeometry(0.96, 1, 48),
    new T.MeshBasicMaterial({
      color: 0x4af5d6,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  private readonly darts = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({ color: 0x8cf9ff }),
    MAX_WASP_SHOTS,
  );
  private transform = new T.Object3D();
  constructor() {
    this.chips.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.chips.frustumCulled = false;
    const chassis = new T.Mesh(
      new T.SphereGeometry(0.16, 8, 6),
      new T.MeshStandardMaterial({ color: 0xfbb542, emissive: 0x382009 }),
    );
    chassis.scale.set(1.25, 0.78, 1);
    this.rotor.add(chassis);
    const wing = new T.Mesh(
      new T.BoxGeometry(0.78, 0.035, 0.13),
      new T.MeshStandardMaterial({ color: 0x49eacf, emissive: 0x143832 }),
    );
    wing.position.y = 0.12;
    this.rotor.add(wing);
    this.bell.rotation.x = -Math.PI / 2;
    this.darts.frustumCulled = false;
    this.darts.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.group.add(this.chips, this.rotor, this.bell, this.darts);
  }
  draw(kit: FieldKit | undefined, player: Point, reduced: boolean, effects?: readonly Footprint[]) {
    this.group.visible = Boolean(kit);
    if (!kit) return;
    if (!this.tools && effects?.some(isGearMark)) {
      this.tools = new ToolMarks();
      this.group.add(this.tools.parts, this.tools.rings);
    }
    this.tools?.draw(effects ?? EMPTY, player, reduced);
    const time = reduced ? 0 : kit.time;
    const o = this.transform;
    this.chips.count = kit.drops.length;
    for (let i = 0; i < kit.drops.length; i++) {
      const d = kit.drops[i],
        large = d.kind !== 'xp';
      const size = d.kind === 'impeller' ? 2.45 : large ? 1.7 : Math.min(1.28, 0.85 + d.value * 0.045);
      o.position.set(d.x, 0.24 + (large ? 0.1 : 0) + Math.sin(time * 3 + d.id) * 0.035, d.z);
      o.rotation.set(0, d.id + time * 1.35, large ? 0.18 : 0);
      o.scale.set(size, size * (large ? 1.1 : 0.88), size);
      o.updateMatrix();
      this.chips.setMatrixAt(i, o.matrix);
      this.chips.setColorAt(i, PAINT[d.kind]);
    }
    if (this.chips.count) {
      this.chips.instanceMatrix.needsUpdate = true;
      if (this.chips.instanceColor) this.chips.instanceColor.needsUpdate = true;
    }
    this.rotor.visible = Boolean(kit.rank.rotor);
    this.rotor.position.set(
      this.tools?.station?.x ?? player.x + Math.cos(kit.time * 2.35) * 0.84,
      1.3 + Math.sin(time * 4) * 0.06,
      this.tools?.station?.z ?? player.z + Math.sin(kit.time * 2.35) * 0.84,
    );
    this.rotor.rotation.y = time * 6;
    this.bell.visible = kit.ringFlash > 0;
    if (this.bell.visible) {
      this.bell.position.set(kit.ringOrigin.x, 0.13, kit.ringOrigin.z);
      this.bell.scale.setScalar(kit.ringRadius * (reduced ? 0.87 : 1 - kit.ringFlash / 0.42));
      this.bell.material.opacity = 0.3 + kit.ringFlash;
    }
    this.darts.count = kit.wasps.length;
    for (let i = 0; i < kit.wasps.length; i++) {
      const shot = kit.wasps[i];
      o.position.set(shot.x, 0.88, shot.z);
      o.rotation.set(0, Math.atan2(shot.ux, shot.uz), 0);
      o.scale.set(0.095, 0.095, 0.26);
      o.updateMatrix();
      this.darts.setMatrixAt(i, o.matrix);
    }
    if (this.darts.count) this.darts.instanceMatrix.needsUpdate = true;
  }
}

const EMPTY: readonly Footprint[] = [];
const isGearMark = (f: Footprint) => f.source[0] === 'G';
