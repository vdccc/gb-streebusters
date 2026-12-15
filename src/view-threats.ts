import * as T from 'three';
import type { Enemy, FlameJet, ThreatBolt } from './model';
import { HAULER_NOZZLE, MAX_THREAT_BOLTS, MAX_THREAT_LANES, THREAT_COMMIT } from './threats';

const DASHES = 4;
const JET_PARTS = 9;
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
  private readonly trail = this.batch(this.box, 0xff653b, MAX_THREAT_BOLTS);
  private readonly core = this.batch(new T.SphereGeometry(1, 8, 6), 0xffefac, MAX_THREAT_BOLTS);

  private readonly plume = this.batch(this.box, 0xff5d1e, JET_PARTS);
  private readonly hotCore = this.batch(this.box, 0xffde80, JET_PARTS);
  private readonly pilot = this.batch(new T.SphereGeometry(1, 8, 6), 0xff9f36, 1);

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
    jet?: FlameJet,
  ) {
    const unit = enemies.find((enemy) => enemy.hp > 0 && enemy.threat);
    const fan = unit?.threat;
    const live = bolts?.length ?? 0;
    this.group.visible = !!fan || live > 0 || !!jet;
    this.pilot.count = this.plume.count = this.hotCore.count = 0;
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

  private drawJet(jet: FlameJet, reduced: boolean) {
    const length = jet.length - HAULER_NOZZLE;
    if (length <= 0) return;
    const yaw = Math.atan2(jet.dx, jet.dz);
    const segment = length / JET_PARTS;
    for (let i = 0; i < JET_PARTS; i++) {
      const t = (i + 0.5) / JET_PARTS;
      const at = HAULER_NOZZLE + length * t;
      const phase = reduced ? 0 : Math.sin(jet.age * 37 - i * 1.4);
      const x = jet.x + jet.dx * at + jet.dz * phase * 0.036 * t;
      const z = jet.z + jet.dz * at - jet.dx * phase * 0.036 * t;
      const y = NOZZLE_Y + 0.06 * phase * t - 0.23 * t * t;
      const width = (0.13 + 0.2 * Math.sin(t * Math.PI)) * (1 + phase * 0.18);
      // Slightly overlapping sections read as a continuous jet, not a row of bolts.
      const span = segment * (i === 0 || i === JET_PARTS - 1 ? 1 : 1.13);
      this.place(this.plume, this.plume.count++, x, y, z, width, span, yaw, width * 0.63);
      this.place(
        this.hotCore,
        this.hotCore.count++,
        x,
        y + 0.035,
        z,
        width * 0.45,
        span,
        yaw,
        width * 0.32,
      );
    }
    this.plume.instanceMatrix.needsUpdate = this.hotCore.instanceMatrix.needsUpdate = true;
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
