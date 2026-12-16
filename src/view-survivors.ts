import * as T from 'three';
import { SALVAGE_CAP, type FieldKit } from './survivors';
import type { Point } from './model';

const PAINT = {
  xp: new T.Color(0x54f0ca),
  magnet: new T.Color(0xb69aff),
  cache: new T.Color(0xffcb43),
  impeller: new T.Color(0xff732b),
};
// One pooled draw for all salvage, regardless of horde size.
export class FieldKitView {
  readonly group = new T.Group();
  private chips = new T.InstancedMesh(
    new T.OctahedronGeometry(0.2),
    new T.MeshStandardMaterial({ roughness: 0.27, metalness: 0.28, emissive: 0x16312a }),
    SALVAGE_CAP + 1,
  );
  private rotor = new T.Group();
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
  private lines = new Float32Array(3 * 6);
  private geometry = new T.BufferGeometry();
  private line = new T.LineSegments(
    this.geometry,
    new T.LineBasicMaterial({ color: 0x8cf9ff, transparent: true, opacity: 0.9 }),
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
    this.geometry.setAttribute(
      'position',
      new T.BufferAttribute(this.lines, 3).setUsage(T.DynamicDrawUsage),
    );
    this.line.frustumCulled = false;
    this.group.add(this.chips, this.rotor, this.bell, this.line);
  }
  draw(kit: FieldKit | undefined, player: Point, reduced: boolean) {
    this.group.visible = Boolean(kit);
    if (!kit) return;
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
      player.x + Math.cos(kit.time * 2.35) * 0.84,
      1.3 + Math.sin(time * 4) * 0.06,
      player.z + Math.sin(kit.time * 2.35) * 0.84,
    );
    this.rotor.rotation.y = time * 6;
    this.bell.visible = kit.ringFlash > 0;
    if (this.bell.visible) {
      this.bell.position.set(kit.ringOrigin.x, 0.13, kit.ringOrigin.z);
      this.bell.scale.setScalar(kit.ringRadius * (reduced ? 0.87 : 1 - kit.ringFlash / 0.42));
      this.bell.material.opacity = 0.3 + kit.ringFlash;
    }
    const n = Math.min(3, kit.beams.length);
    this.line.visible = n > 0;
    if (n) {
      for (let i = 0; i < n; i++) {
        const b = kit.beams[i];
        this.lines.set([kit.drone.x, 1.3, kit.drone.z, b.x, 0.55, b.z], i * 6);
      }
      this.geometry.attributes.position.needsUpdate = true;
      this.geometry.setDrawRange(0, n * 2);
    }
  }
}
