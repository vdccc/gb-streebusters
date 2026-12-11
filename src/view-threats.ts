import * as T from 'three';
import type { Enemy, ThreatBolt } from './model';
import { MAX_THREAT_BOLTS, MAX_THREAT_LANES, THREAT_COMMIT } from './threats';

const DASHES = 4;

/** The warning draws the same terrain-clipped rails the simulated bolts will follow. */
export class ThreatView {
  readonly group = new T.Group();
  private readonly matrix = new T.Object3D();
  private readonly box = new T.BoxGeometry(1, 1, 1);
  private readonly warming = new T.Color(0xffae63);
  private readonly ready = new T.Color(0xffe6a8);
  private readonly rail = this.batch(this.box, 0x632625, MAX_THREAT_LANES * DASHES);
  private readonly charge = this.batch(this.box, 0xffae63, MAX_THREAT_LANES * DASHES);
  private readonly trail = this.batch(this.box, 0xff653b, MAX_THREAT_BOLTS);
  private readonly core = this.batch(new T.SphereGeometry(1, 8, 6), 0xffefac, MAX_THREAT_BOLTS);

  constructor() {
    this.group.name = 'Machine pressure patterns';
    this.group.visible = false;
  }

  private batch(geo: T.BufferGeometry, color: number, capacity: number) {
    const mesh = new T.InstancedMesh(geo, new T.MeshBasicMaterial({ color }), capacity);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  draw(enemies: readonly Enemy[], bolts: readonly ThreatBolt[] | undefined, reduced: boolean) {
    const unit = enemies.find((enemy) => enemy.hp > 0 && enemy.threat);
    const fan = unit?.threat;
    const live = bolts?.length ?? 0;
    this.group.visible = !!fan || live > 0;
    this.rail.count = this.charge.count = 0;
    this.core.count = this.trail.count = live;
    if (fan) {
      const loaded = reduced ? 0.85 : 1 - unit.windup / fan.duration;
      (this.charge.material as T.MeshBasicMaterial).color.copy(
        unit.windup <= THREAT_COMMIT ? this.ready : this.warming,
      );
      for (const { dx, dz, length } of fan.rays) {
        const usable = length - 0.42;
        if (usable < 0.16) continue;
        const yaw = Math.atan2(dx, dz);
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
      const { x, z, dx, dz } = bolts![i];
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
    if (live) this.core.instanceMatrix.needsUpdate = this.trail.instanceMatrix.needsUpdate = true;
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
