import * as T from 'three';
import {
  STRAIGHT_HALF_WIDTH,
  STRAIGHT_REACH,
  SWEEP_HALF_ANGLE,
  SWEEP_REACH,
  type SpiderCrane,
} from './spider-crane';
import { groundRing } from './view-craft';

const danger = 0xff4758;
const amber = 0xffc15e;
const edge = 0xffefbf;
const ready = 0x62ffce;

function paint(color: number, opacity = 1) {
  return new T.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    side: T.DoubleSide,
  });
}

// Local +Z points along the crane's locked heading.
function sector(inner: number, outer: number, half: number, ink: T.MeshBasicMaterial) {
  const arc = new T.RingGeometry(inner, outer, 64, 1, -Math.PI / 2 - half, 2 * half);
  return new T.Mesh(arc.rotateX(-Math.PI / 2), ink);
}

interface Corridor {
  group: T.Group;
  fill: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>;
}

function corridor(halfWidth: number, tint: number): Corridor {
  const group = new T.Group();
  const bed = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const fill = new T.Mesh(bed, paint(tint, 0.28));
  fill.scale.x = halfWidth * 2;
  fill.position.z = 0.5;
  group.add(fill);
  for (const sign of [-1, 1]) {
    const rail = new T.Mesh(bed, paint(edge));
    rail.position.set(sign * halfWidth, 0.01, 0.5);
    rail.scale.x = 0.07;
    group.add(rail);
  }
  const chevron = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  for (let i = 1; i < 12; i++) {
    for (const side of [-1, 1]) {
      const mark = new T.Mesh(chevron, paint(edge, 0.7));
      mark.position.set(side * halfWidth * 0.35, 0.02, i / 12 + side * 0.014);
      mark.scale.set(halfWidth * 0.5, 1, 0.022);
      mark.rotation.y = side * 0.52;
      group.add(mark);
    }
  }
  return { group, fill };
}

export class SpiderCraneTells {
  readonly group = new T.Group();
  private readonly aim = new T.Group();
  private readonly straight: Corridor;
  private readonly sweepFill = sector(0.16, 1, SWEEP_HALF_ANGLE, paint(danger, 0.24));
  private readonly sweepEdge = sector(0.955, 1, SWEEP_HALF_ANGLE, paint(danger));
  private readonly sweepRim = sector(0.955, 0.978, SWEEP_HALF_ANGLE, paint(edge));
  private readonly sweepWarn = sector(0.16, 1, SWEEP_HALF_ANGLE, paint(amber, 0.2));
  private readonly sweepWarnEdge = sector(0.955, 1, SWEEP_HALF_ANGLE, paint(amber, 0.9));
  private readonly blade = new T.Group();
  private readonly focus = new T.Mesh(groundRing(0.78, 1, 24), paint(ready, 0.95));

  constructor() {
    this.straight = corridor(STRAIGHT_HALF_WIDTH, danger);
    this.straight.group.name = 'crane-straight-tell';
    this.sweepWarn.name = 'crane-sweep-warn';
    this.sweepFill.name = 'crane-sweep-tell';
    this.blade.name = 'crane-sweep-blade';
    this.focus.name = 'crane-focus';
    this.straight.group.scale.z = STRAIGHT_REACH;
    this.sweepEdge.position.y = 0.01;
    this.sweepRim.position.y = 0.02;
    this.sweepWarnEdge.position.y = 0.01;
    this.focus.renderOrder = 3;
    this.blade.visible = false;
    this.field(this.sweepFill, SWEEP_REACH);
    this.field(this.sweepEdge, SWEEP_REACH);
    this.field(this.sweepRim, SWEEP_REACH);
    this.field(this.sweepWarn, SWEEP_REACH);
    this.field(this.sweepWarnEdge, SWEEP_REACH);
    const blade = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), paint(edge, 0.92));
    blade.scale.set(0.18, 1, SWEEP_REACH);
    blade.position.z = SWEEP_REACH / 2;
    this.blade.add(blade);
    this.aim.add(
      this.straight.group,
      this.sweepFill,
      this.sweepEdge,
      this.sweepRim,
      this.sweepWarn,
      this.sweepWarnEdge,
      this.blade,
    );
    this.group.add(this.aim, this.focus);
  }

  private field(mesh: T.Mesh, reach: number) {
    mesh.scale.set(reach, 1, reach);
    mesh.position.y = 0.04;
  }

  draw(boss: SpiderCrane) {
    const { x, z, yaw, phase } = boss;
    this.group.position.set(x, 0.105, z);
    this.aim.rotation.y = yaw;
    const straightWarn = phase === 'straightWarn';
    const straightStrike = phase === 'straightStrike';
    this.straight.group.visible = straightWarn || straightStrike;
    if (this.straight.group.visible) {
      const hit = straightStrike;
      this.straight.fill.material.color.setHex(hit ? danger : amber);
      this.straight.fill.material.opacity = hit ? 0.44 : 0.26;
      this.straight.group.scale.z = STRAIGHT_REACH;
    }
    const sweepWarn = phase === 'sweepWarn';
    const sweepStrike = phase === 'sweepStrike';
    const sweepVisible = sweepWarn || sweepStrike;
    this.sweepWarn.visible = this.sweepWarnEdge.visible = sweepWarn;
    this.sweepFill.visible = this.sweepEdge.visible = this.sweepRim.visible = sweepStrike;
    this.sweepFill.material.opacity = 0.24 + 0.2 * boss.progress;
    this.blade.visible = sweepStrike;
    if (sweepStrike) this.blade.rotation.y = boss.sweepOffset;
    if (!sweepVisible) this.blade.visible = false;

    const face = boss.active;
    const focused = !!face && phase === 'exposed';
    this.focus.visible = focused;
    if (face && focused) {
      this.focus.position.set(face.x - x, 0.02, face.z - z);
      const radius = face.radius + 0.55 + (1 - boss.progress) * 0.12;
      this.focus.scale.setScalar(radius);
    }
  }
}
