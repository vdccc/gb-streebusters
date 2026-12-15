import * as T from 'three';
import type { Enemy, OilFire, ThreatBolt } from './model';
import {
  IGNITION_DELAY,
  MAX_OIL_FIRES,
  MAX_THREAT_BOLTS,
  MAX_THREAT_LANES,
  THREAT_COMMIT,
} from './threats';

const DASHES = 4;
const TONGUES = 7;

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

  private readonly disk = new T.CylinderGeometry(1, 1, 1, 16);
  private readonly slick = this.batch(this.disk, 0x39212c, MAX_OIL_FIRES);
  private readonly rim = this.batch(this.disk, 0xff7629, MAX_OIL_FIRES);
  private readonly flame = this.batch(
    new T.ConeGeometry(1, 1, 5),
    0xff5924,
    MAX_OIL_FIRES * TONGUES + MAX_THREAT_BOLTS * 3 + 1,
  );
  private readonly spark = this.batch(
    new T.OctahedronGeometry(1),
    0xffdc5d,
    MAX_OIL_FIRES * TONGUES + MAX_THREAT_BOLTS * 3 + 1,
  );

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

  draw(
    enemies: readonly Enemy[],
    bolts: readonly ThreatBolt[] | undefined,
    reduced: boolean,
    fires: readonly OilFire[] = [],
  ) {
    const unit = enemies.find((enemy) => enemy.hp > 0 && enemy.threat);
    const fan = unit?.threat;
    const live = bolts?.length ?? 0;
    this.group.visible = !!fan || live > 0 || fires.length > 0;
    this.flame.count = this.spark.count = 0;
    this.rim.count = this.slick.count = fires.length;
    for (const [i, fire] of fires.entries()) {
      const { x, z, radius: r, age } = fire;
      const intensity = Math.min(1, age / IGNITION_DELAY, fire.remaining / 0.25);
      this.place(this.rim, i, x, 0.038, z, r, r, 0, 0.01);
      this.place(this.slick, i, x, 0.049, z, r * 0.92, r * 0.92, 0, 0.01);
      for (let j = 0; j < TONGUES; j++) {
        const angle = j * 2.4;
        const d = 0.28 * Math.sqrt(j) * r;
        const flicker = reduced ? 1 : 1 + 0.27 * Math.sin(age * 15 + j * 7);
        this.tongue(
          x + d * Math.cos(angle),
          z + d * Math.sin(angle),
          0.05,
          r * (0.18 + intensity * 0.47) * flicker,
        );
      }
    }
    if (fires.length) this.rim.instanceMatrix.needsUpdate = this.slick.instanceMatrix.needsUpdate = true;
    this.rail.count = this.charge.count = 0;
    this.core.count = this.trail.count = live;
    if (fan) {
      const loaded = reduced ? 0.85 : 1 - unit.windup / fan.duration;
      if (unit.kind === 'sludge') this.tongue(fan.from.x, fan.from.z, 0.96, 0.44 + loaded * 0.48);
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
      if (bolts![i].flame) {
        for (let j = 0; j < 3; j++) {
          const d = 0.22 * j;
          this.tongue(x - d * dx, z - d * dz, 0.13, 0.78 - d);
        }
      }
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
    if (this.flame.count)
      this.flame.instanceMatrix.needsUpdate = this.spark.instanceMatrix.needsUpdate = true;
    if (live) this.core.instanceMatrix.needsUpdate = this.trail.instanceMatrix.needsUpdate = true;
  }

  private tongue(x: number, z: number, base: number, h: number) {
    this.place(this.flame, this.flame.count++, x, base + h * 0.5, z, h * 0.38, h * 0.38, 0, h);
    this.place(this.spark, this.spark.count++, x, base + h * 0.55, z, h * 0.23, h * 0.23, 0, h * 0.42);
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
