import * as T from 'three';
import type { Player } from './model';
import { GLIDE_MAX_SPEED } from './movement';
import { NOZZLE_ORDER, type NozzleId } from './nozzles';
import { gold, paper, sculpt, water, type Sculpt } from './view-craft';

const navy = 0x102e45;
const frame = 0x28485c;
const cobalt = 0x185c92;
const enamel = 0x228cc0;
const glass = 0x0e3545;
const amber = 0xf98b34;
const steel = 0x8db7bd;
const aqua = 0x7afff1;
const AXLE = Math.PI / 2;
// The cab faces local +Z, so its pilot's right is local -X. Outlets are measured
// from the *same* mount on every rig, not from the owner's center of collision.
const ARM_X = -0.398;
const ARM_Y = 0.87;
const SOCKET = 0.525;
const TIP: Record<NozzleId, number> = {
  narrow: 0.575,
  triple: 0.41,
  wide: 0.325,
  rotary: 0.425,
  hammer: 0.365,
};
const TRIDENT = [0, 0.19, -0.19];
const FAN = [0, 0.12, -0.12, 0.24, -0.24];
export const DRIVE = { side: 0.3, height: 0.565, back: 0.545 } as const;

export function cabHeading(p: Player) {
  const x = p.aim.x - p.x;
  const z = p.aim.z - p.z;
  return Math.hypot(x, z) > 0.03 ? Math.atan2(x, z) : Math.PI;
}

export function driveHeading(p: Player) {
  const v = p.glideVelocity;
  return p.gliding && Math.hypot(v.x, v.z) > 0.16 ? Math.atan2(v.x, v.z) : cabHeading(p);
}

/** The visual connection does not move the simulated sweep or extend its clipped endpoint. */
export function nozzle(p: Player, at: T.Vector3, lane?: number) {
  const yaw = cabHeading(p);
  const x = Math.sin(yaw);
  const z = Math.cos(yaw);
  let lateral = ARM_X;
  if (lane !== undefined) {
    // The sweep measures positive angles from +X toward +Z (opposite model yaw).
    if (p.nozzle === 'triple') lateral += TRIDENT[lane] ?? 0;
    if (p.nozzle === 'wide') lateral += FAN[lane] ?? 0;
    if (p.nozzle === 'rotary') lateral += lane ? -0.108 : 0.108;
  }
  const reach = SOCKET + TIP[p.nozzle];
  return at.set(p.x + x * reach + z * lateral, ARM_Y, p.z + z * reach - x * lateral);
}

function cab(p: Sculpt) {
  // Gimballed upper body, separate from the skating drive frame.
  p.part('bevel', 0, 0.685, 0, 0.62, 0.31, 0.52, frame);
  p.part('bevel', 0, 0.77, 0, 0.65, 0.11, 0.56, gold);
  p.part('bevel', 0, 0.95, 0, 0.753, 0.39, 0.65, navy, 0.08);
  p.part('bevel', 0, 1.07, 0.02, 0.733, 0.37, 0.698, cobalt, 0.14);
  p.part('bevel', 0, 1.145, 0.055, 0.641, 0.31, 0.63, paper, 0.12);
  p.part('bevel', 0, 1.23, 0.075, 0.527, 0.25, 0.584, glass, 0.18);
  p.part('bevel', 0, 1.263, 0.084, 0.462, 0.228, 0.528, 0x147988, 0.18);
  p.part('box', 0, 1.278, 0.31, 0.354, 0.052, 0.082, aqua, 0.3);
  p.part('box', -0.089, 1.375, 0.077, 0.057, 0.019, 0.235, aqua, 0.18, 0.2);
  p.part('bevel', 0, 1.303, -0.162, 0.49, 0.176, 0.245, paper, -0.19);
  p.box(0, 1.399, -0.165, 0.113, 0.041, 0.211, amber);
  p.box(0, 0.965, 0.343, 0.29, 0.15, 0.087, frame);
  for (const side of [-1, 1]) {
    const x = side * 0.44;
    // Sloping rescue-yellow pauldrons and dark split seams read at field-camera scale.
    p.part('tube', x, 0.969, 0, 0.344, 0.263, 0.344, frame, 0, 0, AXLE);
    p.part('bevel', x, 1.034, -0.013, 0.477, 0.232, 0.557, navy, 0.12, 0, -side * 0.12);
    p.part('bevel', x, 1.129, -0.018, 0.468, 0.213, 0.548, amber, 0.125, 0, -side * 0.12);
    p.part('bevel', x, 1.178, 0.003, 0.418, 0.184, 0.455, gold, 0.125, 0, -side * 0.12);
    p.part('box', x, 1.273, -0.007, 0.105, 0.024, 0.343, paper, 0.125, 0, -side * 0.12);
    p.box(side * 0.225, 0.988, 0.305, 0.113, 0.069, 0.082, aqua);
    p.part('box', side * 0.185, 0.965, -0.288, 0.26, 0.42, 0.24, frame, -0.18);
    p.part('bevel', side * 0.185, 1.03, -0.328, 0.285, 0.45, 0.261, enamel, -0.18);
    p.part('bevel', side * 0.185, 1.188, -0.358, 0.296, 0.059, 0.284, paper, -0.18);
    p.part('bevel', side * 0.185, 1.259, -0.367, 0.196, 0.052, 0.194, navy, -0.18);
    p.part('box', side * 0.183, 1.039, -0.465, 0.114, 0.154, 0.029, water, -0.18);
  }
  // Opposite the pressure arm: a short, broad pulse drum with a visible cyan aperture.
  p.part('tube', 0.412, 0.842, 0.269, 0.34, 0.47, 0.34, navy, AXLE);
  p.part('bevel', 0.412, 0.842, 0.368, 0.403, 0.243, 0.403, enamel, AXLE);
  p.part('tube', 0.412, 0.842, 0.518, 0.405, 0.102, 0.405, paper, AXLE);
  p.part('tube', 0.412, 0.842, 0.589, 0.36, 0.079, 0.36, glass, AXLE);
  p.part('tube', 0.412, 0.842, 0.64, 0.251, 0.039, 0.251, aqua, AXLE);
  p.part('tube', 0.412, 0.842, 0.67, 0.124, 0.04, 0.124, cobalt, AXLE);
  for (const z of [0.255, 0.335, 0.415]) p.box(0.412, 1.022, z, 0.204, 0.068, 0.035, aqua);
}

function drive(p: Sculpt) {
  p.part('bevel', 0, 0.542, 0, 0.68, 0.26, 0.495, navy);
  for (const side of [-1, 1]) {
    const x = DRIVE.side * side;
    const y = DRIVE.height;
    p.part('box', x, y, -0.14, 0.244, 0.248, 0.37, frame);
    p.part('bevel', x, y, -0.288, 0.311, 0.285, 0.311, cobalt, AXLE);
    p.part('tube', x, y, -0.4, 0.299, 0.099, 0.299, paper, AXLE);
    p.part('tube', x, y, -0.473, 0.28, 0.115, 0.28, navy, AXLE);
    p.part('tube', x, y, -DRIVE.back + 0.011, 0.193, 0.04, 0.193, water, AXLE);
  }
}

function boot(p: Sculpt) {
  p.part('bevel', 0, -0.082, 0, 0.239, 0.217, 0.216, frame);
  p.part('tube', 0, -0.181, 0.063, 0.214, 0.251, 0.214, navy, 0, 0, AXLE);
  p.part('bevel', 0, -0.233, -0.008, 0.302, 0.206, 0.287, cobalt, -0.14);
  p.part('box', 0, -0.208, 0.107, 0.195, 0.137, 0.08, gold, -0.14);
  p.part('bevel', 0, -0.393, 0.063, 0.37, 0.102, 0.502, navy);
  p.part('bevel', 0, -0.33, 0.098, 0.355, 0.134, 0.468, enamel, 0.066);
  p.part('bevel', 0, -0.34, 0.227, 0.33, 0.12, 0.281, paper, 0.15);
}

function cannon(p: Sculpt) {
  p.part('tube', 0, 0, -0.296, 0.322, 0.507, 0.322, navy, AXLE);
  p.part('bevel', 0, 0, -0.227, 0.343, 0.355, 0.343, enamel, AXLE);
  p.part('tube', 0, 0, -0.079, 0.298, 0.088, 0.298, gold, AXLE);
  p.box(0, 0.163, -0.218, 0.093, 0.07, 0.287, water);
  p.part('tube', 0, 0, -0.017, 0.28, 0.105, 0.28, frame, AXLE);
}

// Build the five couplings just once; only the selected fitting costs a draw.
function fitting(id: NozzleId, p: Sculpt) {
  const z = TIP[id];
  switch (id) {
    case 'narrow':
      p.part('bevel', 0, 0, 0.199, 0.234, 0.376, 0.234, steel, AXLE);
      p.part('tube', 0, 0, 0.411, 0.118, 0.29, 0.118, navy, AXLE);
      p.part('tube', 0, 0, z - 0.084, 0.172, 0.11, 0.172, gold, AXLE);
      p.part('tube', 0, 0, z - 0.018, 0.136, 0.036, 0.136, water, AXLE);
      break;
    case 'triple':
      p.box(0, 0, 0.106, 0.54, 0.192, 0.158, amber);
      for (const side of [-1, 0, 1]) {
        const x = side * 0.19;
        p.part('tube', x, 0, 0.269, 0.131, 0.269, 0.131, navy, AXLE);
        p.part('tube', x, 0, 0.34, 0.156, 0.081, 0.156, paper, AXLE);
        p.part('tube', x, 0, z - 0.018, 0.125, 0.036, 0.125, water, AXLE);
      }
      break;
    case 'wide':
      p.part('bevel', 0, 0, 0.13, 0.573, 0.24, 0.196, paper, -AXLE);
      p.box(0, 0, 0.25, 0.606, 0.125, 0.123, navy);
      p.box(0, 0, z - 0.022, 0.548, 0.063, 0.044, water);
      for (const side of [-1, 1]) p.box(side * 0.286, 0, 0.259, 0.055, 0.152, 0.14, gold);
      break;
    case 'rotary':
      p.part('tube', 0, 0, 0.116, 0.478, 0.192, 0.478, navy, AXLE);
      p.part('tube', 0, 0, 0.212, 0.413, 0.116, 0.413, gold, AXLE);
      for (const side of [-1, 1]) {
        const x = side * 0.108;
        p.part('tube', x, 0, 0.306, 0.184, 0.192, 0.184, steel, AXLE);
        p.part('tube', x, 0, z - 0.038, 0.161, 0.076, 0.161, aqua, AXLE);
      }
      break;
    case 'hammer':
      p.part('bevel', 0, 0, 0.129, 0.443, 0.322, 0.443, navy, -AXLE);
      p.part('tube', 0, 0, 0.225, 0.485, 0.194, 0.485, amber, AXLE);
      p.part('tube', 0, 0, 0.324, 0.41, 0.052, 0.41, navy, AXLE);
      p.part('tube', 0, 0, z - 0.016, 0.328, 0.032, 0.328, water, AXLE);
      for (const side of [-1, 1]) p.box(side * 0.236, 0, 0.17, 0.066, 0.148, 0.33, steel);
  }
}

export class RescueMech {
  readonly group = new T.Group();
  private readonly upper = sculpt(cab);
  private readonly lower = sculpt(drive);
  private readonly boots = [sculpt(boot), sculpt(boot)];
  private readonly arm = sculpt(cannon);
  private readonly heads = NOZZLE_ORDER.map((id) => sculpt((p) => fitting(id, p)));
  private readonly mount = new T.Group();

  constructor() {
    this.group.name = 'Breakwater • municipal response rig';
    this.lower.name = 'Vector drive';
    this.upper.name = 'Pilot cab and pulse unit';
    this.mount.name = 'Pressure arm';
    this.group.add(this.upper, this.lower, this.mount);
    this.lower.add(...this.boots);
    this.mount.add(this.arm, ...this.heads);
    this.mount.position.set(ARM_X, ARM_Y, SOCKET);
    this.heads.forEach((head, i) => {
      head.name = NOZZLE_ORDER[i];
      head.visible = i === 0;
    });
  }

  pose(p: Player, stride: number, reduced: boolean, leaving: boolean) {
    const active = !leaving && p.gliding;
    const speed = active
      ? Math.min(1, Math.hypot(p.glideVelocity.x, p.glideVelocity.z) / GLIDE_MAX_SPEED)
      : 0;
    const gait = reduced || active ? 0 : stride;
    const tilt = active && !reduced ? 0.185 * speed : 0;
    const steer = active ? driveHeading(p) - this.group.rotation.y : 0;
    this.lower.rotation.y = steer;
    // Keep the gun mount locked to the reticle while the mass above the hips banks into travel.
    this.upper.rotation.set(tilt * Math.cos(steer), 0, -tilt * Math.sin(steer) + 0.035 * gait);
    this.upper.position.set(0, Math.abs(gait) * 0.048, 0);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const foot = this.boots[i];
      foot.position.set(
        side * 0.203,
        0.448 + Math.max(0, gait * side) * 0.093,
        active ? -0.14 * speed - side * 0.085 : 0,
      );
      foot.rotation.x = gait * side * 0.46 + tilt;
    }
    for (let i = 0; i < this.heads.length; i++) this.heads[i].visible = NOZZLE_ORDER[i] === p.nozzle;
  }
}
