import * as T from 'three';
import { MASK_FLAME } from './threats';
import { DEMOLITION_TIME, GUARD_ANGLE, SLASH_ANGLE, THRUST_HALF_WIDTH, type Yokai } from './yokai';

const danger = 0xff4758;
const amber = 0xffc15e;
const edge = 0xffefbf;

function paint(color: number, opacity = 1) {
  return new T.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    side: T.DoubleSide,
  });
}

// Each local +Z stencil shares the simulation's locked heading. The thin outer
// line stays visible on snow even when decorative motion is disabled.
function sector(inner: number, outer: number, half: number, ink: T.MeshBasicMaterial) {
  const arc = new T.RingGeometry(inner, outer, 64, 1, -Math.PI / 2 - half, 2 * half);
  return new T.Mesh(arc.rotateX(-Math.PI / 2), ink);
}

function bladeStencil(half: number) {
  const group = new T.Group();
  const shade = sector(0.17, 1, half, paint(danger, 0.26));
  const border = sector(0.96, 1, half, paint(danger));
  const rim = sector(0.96, 0.974, half, paint(edge));
  rim.position.y = 0.01;
  group.add(shade, border, rim);
  return group;
}

function corridor(halfWidth: number, tint: number) {
  const group = new T.Group();
  const bed = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const fill = new T.Mesh(bed, paint(tint, 0.32));
  fill.scale.x = halfWidth * 2;
  fill.position.z = 0.5;
  group.add(fill);
  for (const sign of [-1, 1]) {
    const rail = new T.Mesh(bed, paint(edge));
    rail.position.set(sign * halfWidth, 0.01, 0.5);
    rail.scale.x = 0.065;
    group.add(rail);
  }
  return group;
}

export class YokaiTells {
  readonly group = new T.Group();
  private readonly quake = sector(0.966, 1, Math.PI, paint(amber, 0.8));
  private readonly slash = bladeStencil(SLASH_ANGLE);
  private readonly spin = bladeStencil(Math.PI);
  private readonly sweep = sector(0.42, 1, 0.16, paint(edge, 0.84));
  private readonly thrust = corridor(THRUST_HALF_WIDTH, danger);
  private readonly flame = corridor(0.56 * MASK_FLAME.scale, amber);
  private readonly guard = sector(2.03, 2.12, GUARD_ANGLE, paint(amber));

  constructor() {
    this.group.add(this.quake, this.slash, this.spin, this.sweep, this.thrust, this.flame, this.guard);
    this.sweep.position.y = 0.06;
  }

  draw(boss: Yokai) {
    const { x, z, yaw, action, winding, reach } = boss;
    this.group.position.set(x, 0.105, z);
    this.group.rotation.y = yaw;
    const wave = boss.age / DEMOLITION_TIME - 0.5;
    this.quake.visible = wave > 0 && wave < 1;
    if (this.quake.visible) {
      this.quake.scale.setScalar(22 * wave);
      this.quake.material.opacity = 1 - wave * wave;
    }
    this.guard.visible = boss.guarding;
    this.guard.material.color.setHex(boss.parry > 0 ? 0xb9f9ff : amber);
    this.slash.visible = action === 'slash';
    this.slash.position.z = boss.remainingLunge;
    this.thrust.visible = action === 'thrust';
    if (this.thrust.visible) this.thrust.scale.z = reach + boss.remainingLunge;
    this.spin.visible = action === 'spin';
    this.spin.position.z = winding ? boss.remainingLunge : 0;
    this.flame.visible = action === 'flame' && winding;
    this.sweep.visible = (this.slash.visible || this.spin.visible) && !winding;
    if (this.slash.visible || this.spin.visible) {
      const area = this.spin.visible ? this.spin : this.slash;
      area.scale.set(reach, 1, reach);
      this.sweep.scale.set(reach, 1, reach);
      this.sweep.rotation.y = boss.bladeAngle;
    }
    if (this.flame.visible) this.flame.scale.z = reach + boss.remainingLunge;
  }
}
