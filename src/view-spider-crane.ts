import * as T from 'three';
import type { SpiderCrane, SpiderCranePhase } from './spider-crane';
import { groundRing, sculpt, smooth, type Sculpt, type SculptMesh } from './view-craft';
import * as model from './view-spider-crane-model';

const BOOM_LENGTH = 4;
const PIVOT_Y = 0.5;
const PIVOT_Z = 0.22;
const LEG_ANGLES = [Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4, -Math.PI / 4];

function enamel(recipe: (p: Sculpt) => void) {
  const mesh = sculpt(recipe);
  mesh.material = mesh.material.clone();
  return mesh;
}

function link(mesh: T.Object3D, from: T.Vector3, to: T.Vector3) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const span = Math.hypot(dx, dz);
  mesh.position.copy(from);
  mesh.rotation.set(-Math.atan2(dy, span), Math.atan2(dx, dz), 0, 'YXZ');
  mesh.scale.set(1, 1, Math.hypot(span, dy));
}

interface Leg {
  angle: number;
  upper: SculptMesh;
  lower: SculptMesh;
  knee: SculptMesh;
  foot: SculptMesh;
  hip: T.Vector3;
  kneeAt: T.Vector3;
  footAt: T.Vector3;
}

interface Pod {
  mesh: SculptMesh;
  beacon: SculptMesh;
  x: number;
  z: number;
  yaw: number;
}

interface Pose {
  pitch: number;
  slew: number;
  cargoX: number;
  cargoZ: number;
  crouch: number;
  tilt: number;
  lunge: number;
}

export class SpiderCraneView {
  readonly group = new T.Group();
  private readonly base = new T.Group();
  private readonly slew = new T.Group();
  private readonly boomPivot = new T.Group();
  private readonly cargo = new T.Group();
  private readonly boom = sculpt(model.boom);
  private readonly counter = sculpt(model.counterJib);
  private readonly warning = enamel(model.beaconDome);
  private readonly legs: Leg[] = [];
  private readonly pods: Pod[] = [];

  constructor() {
    this.group.name = 'Spider Crane';
    this.base.add(sculpt(model.pedestal), sculpt(model.tower));
    this.base.name = 'Crane chassis';
    const legMesh = sculpt(model.leg);
    const joint = sculpt(model.joint);
    const foot = sculpt(model.foot);
    for (const angle of LEG_ANGLES) {
      const dx = Math.sin(angle);
      const dz = Math.cos(angle);
      const upper = legMesh.clone();
      const lower = legMesh.clone();
      const knee = joint.clone();
      const pad = foot.clone();
      this.base.add(upper, lower, knee, pad);
      this.legs.push({
        angle,
        upper,
        lower,
        knee,
        foot: pad,
        hip: new T.Vector3(dx * 0.7, 0.86, dz * 0.7),
        kneeAt: new T.Vector3(dx * 1.95, 1.56, dz * 1.95),
        footAt: new T.Vector3(dx * 2.72, 0.06, dz * 2.72),
      });
    }

    for (const id of [1, 2, 3] as const) {
      const offset = this.partOffset(id);
      const yaw = Math.atan2(offset.x, offset.z);
      const mesh = enamel(model.pod);
      mesh.name = `Crane part ${id}`;
      const beacon = enamel(model.beacon);
      beacon.name = `Crane beacon ${id}`;
      mesh.position.set(offset.x, 0, offset.z);
      mesh.rotation.y = yaw;
      beacon.position.set(offset.x, 1.22, offset.z);
      this.base.add(mesh, beacon);
      this.pods.push({ mesh, beacon, x: offset.x, z: offset.z, yaw });
    }

    this.slew.name = 'Crane slew';
    this.slew.position.y = 2.72;
    this.slew.add(sculpt(model.slewing));
    this.boomPivot.name = 'Boom pivot';
    this.boomPivot.position.set(0, PIVOT_Y, PIVOT_Z);
    this.boom.name = 'Crane boom';
    this.boom.scale.z = BOOM_LENGTH;
    this.boomPivot.add(this.boom);
    this.counter.position.set(0, 1.18, -0.22);
    this.slew.add(this.boomPivot, this.counter, this.cargo);
    this.cargo.name = 'Hanging cargo block';
    this.cargo.add(sculpt(model.cargo));
    this.warning.position.set(0, 1.19, -0.28);
    this.warning.name = 'Crane warning lamp';
    this.slew.add(this.warning);

    const contact = new T.Mesh(
      groundRing(0, 1, 20),
      new T.MeshBasicMaterial({ color: 0x223b40, transparent: true, opacity: 0.28, depthWrite: false }),
    );
    contact.position.y = 0.045;
    contact.scale.set(3.15, 1, 3.15);
    contact.renderOrder = 1;
    this.group.add(contact, this.base, this.slew);
  }

  private partOffset(id: 1 | 2 | 3) {
    const offsets = [
      { x: 0, z: 1.65 },
      { x: -1.65, z: 0 },
      { x: 1.65, z: 0 },
    ];
    return offsets[id - 1];
  }

  private pose(boss: SpiderCrane, time: number, reduced: boolean): Pose {
    const progress = boss.progress;
    const phase = boss.phase;
    const idle = reduced ? 0 : Math.sin(time * 1.5);
    const pose: Pose = {
      pitch: 0.08 + idle * 0.018,
      slew: boss.yaw,
      cargoX: reduced ? 0 : Math.sin(time * 1.35) * 0.06,
      cargoZ: reduced ? 0 : Math.cos(time * 1.1) * 0.04,
      crouch: 0,
      tilt: 0,
      lunge: 0,
    };
    const set = (values: Partial<Pose>) => Object.assign(pose, values);
    switch (phase) {
      case 'straightWarn': {
        const lift = smooth(0, 1, progress);
        set({
          pitch: 0.08 - 0.66 * lift,
          cargoX: 0.32 * lift,
          cargoZ: -0.1 * lift,
          crouch: 0.55 * lift,
          tilt: -0.05 * lift,
        });
        break;
      }
      case 'straightStrike': {
        const slam = smooth(0, 0.35, progress);
        set({
          pitch: 0.08 - 0.66 + 0.96 * slam,
          cargoX: -0.52 * Math.sin(Math.PI * progress),
          cargoZ: 0.12 * Math.sin(Math.PI * progress),
          crouch: 0.55 - 0.35 * slam,
          tilt: 0.07 * Math.sin(Math.PI * progress),
          lunge: 0.34 * Math.sin(Math.PI * Math.min(1, progress * 1.5)),
        });
        break;
      }
      case 'sweepWarn': {
        set({
          pitch: -0.12,
          slew: boss.yaw + boss.sweepOffset,
          cargoX: -0.08,
          cargoZ: 0.25 * smooth(0, 1, progress),
          crouch: 0.24 * progress,
          tilt: -0.04 * progress,
        });
        break;
      }
      case 'sweepStrike': {
        const arc = Math.sin(Math.PI * progress);
        set({
          pitch: 0.04,
          slew: boss.yaw + boss.sweepOffset,
          cargoX: -0.16 * arc,
          cargoZ: -0.42 * arc + (reduced ? 0 : Math.sin(time * 9) * 0.05),
          crouch: 0.28 * arc,
          tilt: 0.05 * arc,
          lunge: 0.14 * arc,
        });
        break;
      }
      case 'exposed': {
        set({
          pitch: 0.36,
          cargoX: 0.16 + (reduced ? 0 : Math.sin(time * 2.1) * 0.07),
          cargoZ: reduced ? 0 : Math.cos(time * 1.8) * 0.05,
          crouch: 0.32,
          tilt: 0.06,
        });
        break;
      }
      case 'stagger': {
        const shake = reduced ? 0 : Math.sin(time * 26) * 0.03;
        set({
          pitch: 0.44,
          cargoX: reduced ? 0.2 : 0.2 + Math.sin(time * 7.5) * 0.12,
          cargoZ: reduced ? 0 : Math.cos(time * 6.2) * 0.1,
          crouch: 0.48,
          tilt: 0.09 + shake,
        });
        break;
      }
      case 'shutdown': {
        set({
          pitch: 0.52,
          slew: boss.yaw + 0.24,
          cargoX: 0.24,
          cargoZ: 0.16,
          crouch: 0.6,
          tilt: 0.16,
        });
        break;
      }
    }
    return pose;
  }

  private updateLegs(crouch: number) {
    for (const leg of this.legs) {
      const hip = leg.hip.set(
        Math.sin(leg.angle) * 0.7,
        0.86 - 0.14 * crouch,
        Math.cos(leg.angle) * 0.7,
      );
      const knee = leg.kneeAt.set(
        Math.sin(leg.angle) * 1.95,
        1.56 - 0.4 * crouch,
        Math.cos(leg.angle) * 1.95,
      );
      const foot = leg.footAt.set(Math.sin(leg.angle) * 2.72, 0.06, Math.cos(leg.angle) * 2.72);
      link(leg.upper, hip, knee);
      link(leg.lower, knee, foot);
      leg.knee.position.copy(knee);
      leg.knee.rotation.y = leg.angle;
      leg.foot.position.copy(foot);
    }
  }

  private updatePods(boss: SpiderCrane, time: number, reduced: boolean) {
    for (let i = 0; i < this.pods.length; i++) {
      const pod = this.pods[i];
      const face = boss.couplings[i];
      const active = boss.active === face;
      const broken = face.hp <= 0;
      pod.mesh.position.set(pod.x, 0, pod.z);
      pod.mesh.rotation.set(0, pod.yaw, broken ? 0.08 : 0);
      pod.beacon.position.set(pod.x, 1.22, pod.z);
      const material = pod.mesh.material;
      const beacon = pod.beacon.material;
      if (broken) {
        material.color.setHex(0x6b6b6b);
        material.emissive.setRGB(0, 0, 0);
        pod.beacon.visible = false;
        continue;
      }
      material.color.setHex(0xffffff);
      pod.beacon.visible = true;
      const pulse = reduced ? 1 : 0.7 + 0.3 * Math.sin(time * 7 + i * 1.7);
      if (active) {
        material.emissive.setRGB(0.02 * pulse, 0.42 * pulse, 0.3 * pulse);
        beacon.color.setHex(0x62ffce);
        beacon.emissive.setRGB(0.15 * pulse, 1.25 * pulse, 0.82 * pulse);
        pod.beacon.scale.setScalar(1 + 0.28 * pulse);
      } else {
        material.emissive.setRGB(0, 0, 0);
        beacon.color.setHex(0xff594a);
        beacon.emissive.setRGB(0.35 * pulse, 0.04 * pulse, 0.03 * pulse);
        pod.beacon.scale.setScalar(0.85);
      }
    }
  }

  private updateWarning(phase: SpiderCranePhase, time: number, reduced: boolean) {
    const alert =
      phase === 'straightWarn' ||
      phase === 'sweepWarn' ||
      phase === 'straightStrike' ||
      phase === 'sweepStrike';
    const material = this.warning.material;
    if (alert) {
      const pulse = reduced ? 1 : 0.65 + 0.35 * Math.sin(time * 18);
      material.emissive.setRGB(1.4 * pulse, 0.22 * pulse, 0.1 * pulse);
      this.warning.scale.setScalar(1.05 + 0.18 * pulse);
    } else if (phase === 'exposed') {
      material.emissive.setRGB(0.08, 0.55, 0.38);
      this.warning.scale.setScalar(1);
    } else {
      material.emissive.setRGB(0.08, 0.02, 0.02);
      this.warning.scale.setScalar(0.9);
    }
  }

  draw(boss: SpiderCrane, reduced: boolean): void {
    this.group.position.set(boss.x, 0, boss.z);
    const time = reduced ? 0 : boss.ageTicks / 60;
    const pose = this.pose(boss, time, reduced);
    this.base.position.y = -0.1 * pose.crouch;
    this.base.rotation.z = pose.tilt;
    this.updateLegs(pose.crouch);
    this.slew.position.set(
      Math.sin(boss.yaw) * pose.lunge,
      2.72 - 0.12 * pose.crouch,
      Math.cos(boss.yaw) * pose.lunge,
    );
    this.slew.rotation.set(0, pose.slew, 0);
    this.boomPivot.rotation.x = pose.pitch;
    const tipY = PIVOT_Y - Math.sin(pose.pitch) * BOOM_LENGTH;
    const tipZ = PIVOT_Z + Math.cos(pose.pitch) * BOOM_LENGTH;
    this.cargo.position.set(0, tipY, tipZ);
    this.cargo.rotation.set(pose.cargoX, reduced ? 0 : Math.sin(time * 3.4) * 0.08, pose.cargoZ);
    this.updatePods(boss, time, reduced);
    this.updateWarning(boss.phase, time, reduced);
  }
}
