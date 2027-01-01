import * as T from 'three';
import type { Player } from './model';
import { GLIDE_MAX_SPEED } from './movement';
import { NOZZLE_ORDER, rotorAngles, type Mutator, type NozzleId } from './nozzles';
import { gold, sculpt, water, type Sculpt } from './view-craft';

const navy = 0x0b1c34;
const frame = 0x25445f;
const cobalt = 0x1558ae;
const enamel = 0x168fd2;
const glass = 0x092a43;
const amber = 0xff803e;
const steel = 0x99b9d1;
const aqua = 0x8dffe7;
const ceramic = 0xe9f7ff;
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
  conductor: 0.465,
  W01: 0.39,
  W02: 0.48,
  W03: 0.35,
  W04: 0.53,
  W05: 0.46,
  W06: 0.42,
  W07: 0.56,
  W08: 0.38,
  W09: 0.315,
  W10: 0.36,
  W11: 0.52,
  W12: 0.44,
};
const TRIDENT = [0, 0.19, -0.19];
const FAN = [0, 0.12, -0.12, 0.24, -0.24];

function ports(modifier: Mutator) {
  const radius = modifier === 'standard' ? 0.108 : 0.144;
  return rotorAngles(modifier).map((angle) => ({
    x: radius * Math.cos(angle),
    y: radius * Math.sin(angle),
  }));
}

const outlets = { standard: ports('standard'), quad: ports('quad'), octo: ports('octo') };

function rotorHead(modifier: Mutator) {
  return modifier === 'quad' || modifier === 'octo' ? modifier : 'standard';
}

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
  outletOffset(at, p.nozzle, p.mutator, lane, Math.sin(yaw), Math.cos(yaw));
  at.x += p.x;
  at.z += p.z;
  return at;
}

export function outletOffset(
  at: T.Vector3,
  id: NozzleId,
  modifier: Mutator,
  lane: number | undefined,
  x: number,
  z: number,
) {
  let lateral = ARM_X;
  let height = ARM_Y;
  if (lane !== undefined) {
    // The sweep measures positive angles from +X toward +Z (opposite model yaw).
    if (id === 'triple') lateral += TRIDENT[lane] ?? 0;
    if (id === 'wide') lateral += FAN[lane] ?? 0;
    if (id === 'rotary') {
      const port = outlets[rotorHead(modifier)][lane];
      lateral += port.x;
      height += port.y;
    }
  }
  const reach = SOCKET + TIP[id];
  return at.set(x * reach + z * lateral, height, z * reach - x * lateral);
}

function helmet(p: Sculpt) {
  // A small head above a broad chest reads as a piloted mech, not a second turret.
  p.part('tube', 0, 1.21, 0.028, 0.249, 0.194, 0.249, frame);
  p.part('armor', 0, 1.367, 0.062, 0.435, 0.34, 0.424, navy);
  p.part('armor', 0, 1.438, 0.018, 0.408, 0.235, 0.362, ceramic);
  p.part('armor', 0, 1.407, 0.182, 0.357, 0.145, 0.279, glass, 0.16);
  p.part('armor', 0, 1.294, 0.142, 0.283, 0.161, 0.324, steel, 0.06);
  for (const side of [-1, 1]) {
    // Separate angled eyes are visible from the street camera, even in the middle of spray.
    p.part('box', side * 0.067, 1.42, 0.294, 0.128, 0.048, 0.063, aqua, 0.27, side * 0.33, side * 0.22);
    p.part(
      'armor',
      side * 0.148,
      1.345,
      0.126,
      0.142,
      0.17,
      0.26,
      ceramic,
      -0.09,
      side * 0.27,
      -side * 0.24,
    );
    p.part('armor', side * 0.097, 1.555, 0.108, 0.095, 0.235, 0.141, gold, -0.46, 0, -side * 0.71);
  }
  p.part('armor', 0, 1.512, 0.208, 0.115, 0.127, 0.117, amber, 0.14);
  p.box(0, 1.527, -0.095, 0.13, 0.028, 0.216, cobalt);
}

function cab(p: Sculpt) {
  // Gimballed upper body, separate from the skating drive frame.
  p.part('bevel', 0, 0.685, 0, 0.62, 0.31, 0.52, frame);
  p.part('armor', 0, 0.788, 0.015, 0.661, 0.145, 0.597, gold);
  p.part('armor', 0, 0.955, -0.022, 0.758, 0.404, 0.711, navy, 0.08);
  p.part('armor', 0, 1.059, 0.057, 0.777, 0.342, 0.726, cobalt, 0.14);
  p.part('armor', 0, 1.065, 0.284, 0.463, 0.191, 0.337, ceramic, 0.41);
  p.part('armor', 0, 1.049, 0.392, 0.192, 0.091, 0.133, amber, 0.43);
  helmet(p);
  for (const side of [-1, 1]) {
    const x = side * 0.457;
    // Slanted outer shells leave a dark seam around each pauldron.
    p.part('tube', x, 0.969, 0, 0.344, 0.263, 0.344, frame, 0, 0, AXLE);
    p.part('armor', x, 1.036, -0.024, 0.512, 0.227, 0.644, navy, 0.15, side * 0.24, side * 0.16);
    p.part('armor', x, 1.131, -0.022, 0.541, 0.242, 0.627, amber, 0.14, side * 0.24, side * 0.16);
    p.part('armor', x, 1.221, -0.035, 0.438, 0.11, 0.517, ceramic, 0.14, side * 0.24, side * 0.16);
    p.part(
      'box',
      x + side * 0.051,
      1.271,
      -0.079,
      0.077,
      0.019,
      0.281,
      gold,
      0.14,
      side * 0.24,
      side * 0.16,
    );
    p.part('box', side * 0.244, 1.105, 0.298, 0.141, 0.064, 0.085, aqua, 0.43, side * 0.24, 0);
    p.part('box', side * 0.185, 0.965, -0.288, 0.26, 0.42, 0.24, frame, -0.18);
    p.part('armor', side * 0.204, 1.049, -0.351, 0.3, 0.452, 0.317, enamel, -0.24, Math.PI);
    p.part('armor', side * 0.204, 1.251, -0.359, 0.238, 0.123, 0.299, ceramic, -0.24, Math.PI);
    p.part('box', side * 0.204, 1.067, -0.497, 0.108, 0.186, 0.031, water, -0.22);
  }
  // Opposite the pressure arm: a short, broad pulse drum with a visible cyan aperture.
  p.part('tube', 0.412, 0.842, 0.269, 0.34, 0.47, 0.34, navy, AXLE);
  p.part('bevel', 0.412, 0.842, 0.368, 0.403, 0.243, 0.403, enamel, AXLE);
  p.part('tube', 0.412, 0.842, 0.518, 0.405, 0.102, 0.405, ceramic, AXLE);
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
    p.part('tube', x, y, -0.4, 0.299, 0.099, 0.299, steel, AXLE);
    p.part('tube', x, y, -0.473, 0.28, 0.115, 0.28, navy, AXLE);
    p.part('tube', x, y, -DRIVE.back + 0.011, 0.193, 0.04, 0.193, water, AXLE);
  }
}

function boot(p: Sculpt) {
  p.part('bevel', 0, -0.082, 0, 0.239, 0.217, 0.216, frame);
  p.part('tube', 0, -0.181, 0.063, 0.214, 0.251, 0.214, navy, 0, 0, AXLE);
  p.part('armor', 0, -0.207, -0.012, 0.302, 0.248, 0.257, cobalt, -0.14);
  p.part('armor', 0, -0.202, 0.13, 0.261, 0.116, 0.284, ceramic, AXLE + 0.18);
  p.part('box', 0, -0.162, 0.19, 0.147, 0.047, 0.036, gold, -0.19);
  p.part('armor', 0, -0.391, 0.066, 0.377, 0.106, 0.514, navy);
  p.part('armor', 0, -0.343, 0.061, 0.363, 0.137, 0.48, enamel, 0.06);
  p.part('armor', 0, -0.339, 0.225, 0.356, 0.108, 0.267, ceramic, 0.16);
}

function cannon(p: Sculpt) {
  p.part('tube', 0, 0, -0.296, 0.322, 0.507, 0.322, navy, AXLE);
  p.part('bevel', 0, 0, -0.227, 0.343, 0.355, 0.343, enamel, AXLE);
  p.part('tube', 0, 0, -0.079, 0.298, 0.088, 0.298, gold, AXLE);
  p.box(0, 0.163, -0.218, 0.093, 0.07, 0.287, water);
  p.part('tube', 0, 0, -0.017, 0.28, 0.105, 0.28, frame, AXLE);
}

// Cast heads share one throat. The attachment is visible above it from the street camera.
function launcher(id: NozzleId, p: Sculpt, z: number) {
  p.part('tube', 0, 0, z / 2, 0.22, z - 0.04, 0.22, navy, AXLE);
  p.part('tube', 0, 0, z - 0.066, 0.25, 0.065, 0.25, gold, AXLE);
  p.part('tube', 0, 0, z - 0.018, 0.182, 0.036, 0.182, aqua, AXLE);
  switch (id) {
    case 'W01':
      for (const side of [-1, 1]) {
        p.box(side * 0.16, 0, 0.17, 0.14, 0.32, 0.28, ceramic);
        p.box(side * 0.16, 0.17, 0.17, 0.07, 0.035, 0.22, enamel);
      }
      break;
    case 'W02':
      for (const at of [0.09, 0.21, 0.33]) p.box(0, 0, at, 0.51, 0.28, 0.06, amber);
      break;
    case 'W03':
      p.part('tube', 0, 0, 0.15, 0.49, 0.23, 0.49, enamel, AXLE);
      p.part('tube', 0, 0, 0.19, 0.51, 0.055, 0.51, ceramic, AXLE);
      break;
    case 'W04':
      p.part('tube', 0, 0, 0.32, 0.19, 0.52, 0.19, steel, 0, 0, AXLE);
      for (const side of [-1, 1]) p.box(side * 0.24, 0, 0.32, 0.08, 0.27, 0.23, amber);
      break;
    case 'W05':
      p.box(0, 0, 0.12, 0.47, 0.2, 0.12, ceramic);
      p.box(-0.2, 0, 0.24, 0.1, 0.2, 0.33, enamel);
      p.box(-0.156, 0, 0.38, 0.18, 0.18, 0.08, aqua);
      break;
    case 'W06':
      p.part('ball', 0, 0.06, 0.17, 0.43, 0.51, 0.36, enamel);
      p.part('tube', 0, 0.3, 0.17, 0.19, 0.06, 0.19, gold);
      break;
    case 'W07':
      p.box(-0.13, 0, 0.25, 0.09, 0.22, 0.46, ceramic);
      for (const at of [0.1, 0.37]) p.part('tube', -0.21, 0, at, 0.18, 0.23, 0.18, amber);
      break;
    case 'W08':
      p.part('bevel', 0, 0.08, 0.16, 0.32, 0.38, 0.32, steel);
      p.box(0, 0.27, 0.16, 0.43, 0.08, 0.12, amber);
      break;
    case 'W09':
      p.box(0, 0, 0.11, 0.58, 0.19, 0.14, cobalt);
      for (const side of [-1, 1]) p.box(side * 0.25, 0, 0.17, 0.08, 0.41, 0.22, ceramic);
      break;
    case 'W10':
      p.box(0, -0.09, 0.15, 0.56, 0.11, 0.22, steel);
      p.part('tube', 0, -0.13, 0.25, 0.16, 0.66, 0.16, enamel, 0, 0, AXLE);
      break;
    case 'W11':
      for (const side of [-1, 1]) {
        p.part('box', side * 0.16, 0, 0.2, 0.38, 0.11, 0.1, amber, 0, side * 0.6);
        p.box(side * 0.3, 0, 0.09, 0.07, 0.17, 0.1, steel);
      }
      break;
    case 'W12':
      p.part('tube', 0, 0.04, 0.18, 0.33, 0.38, 0.33, aqua, 0, 0, AXLE);
      for (const side of [-1, 1])
        p.part('tube', side * 0.19, 0.04, 0.18, 0.4, 0.06, 0.4, cobalt, 0, 0, AXLE);
      break;
  }
}

// Build the couplings just once; only the selected fitting costs a draw.
function fitting(id: NozzleId, p: Sculpt, rotor: keyof typeof outlets = 'standard') {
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
        p.part('tube', x, 0, 0.34, 0.156, 0.081, 0.156, ceramic, AXLE);
        p.part('tube', x, 0, z - 0.018, 0.125, 0.036, 0.125, water, AXLE);
      }
      break;
    case 'wide':
      p.part('bevel', 0, 0, 0.13, 0.573, 0.24, 0.196, ceramic, -AXLE);
      p.box(0, 0, 0.25, 0.606, 0.125, 0.123, navy);
      p.box(0, 0, z - 0.022, 0.548, 0.063, 0.044, water);
      for (const side of [-1, 1]) p.box(side * 0.286, 0, 0.259, 0.055, 0.152, 0.14, gold);
      break;
    case 'rotary': {
      p.part('tube', 0, 0, 0.116, 0.478, 0.192, 0.478, navy, AXLE);
      p.part('tube', 0, 0, 0.212, 0.413, 0.116, 0.413, gold, AXLE);
      const size = rotor === 'standard' ? 0.184 : rotor === 'quad' ? 0.14 : 0.098;
      for (const { x, y } of outlets[rotor]) {
        p.part('tube', x, y, 0.306, size, 0.192, size, steel, AXLE);
        p.part('tube', x, y, z - 0.038, size * 0.87, 0.076, size * 0.87, aqua, AXLE);
      }
      break;
    }
    case 'hammer':
      p.part('bevel', 0, 0, 0.129, 0.443, 0.322, 0.443, navy, -AXLE);
      p.part('tube', 0, 0, 0.225, 0.485, 0.194, 0.485, amber, AXLE);
      p.part('tube', 0, 0, 0.324, 0.41, 0.052, 0.41, navy, AXLE);
      p.part('tube', 0, 0, z - 0.016, 0.328, 0.032, 0.328, water, AXLE);
      for (const side of [-1, 1]) p.box(side * 0.236, 0, 0.17, 0.066, 0.148, 0.33, steel);
      break;
    case 'conductor':
      p.box(0, 0, 0.104, 0.465, 0.226, 0.17, cobalt);
      p.part('tube', 0, 0, 0.24, 0.154, 0.22, 0.154, navy, AXLE);
      p.part('tube', 0, 0, 0.345, 0.116, 0.04, 0.116, water, AXLE);
      for (const side of [-1, 1]) {
        const x = side * 0.174;
        p.box(x, 0, 0.28, 0.09, 0.12, 0.32, steel);
        p.box(x, 0, 0.225, 0.115, 0.145, 0.058, gold);
        p.box(x, 0, z - 0.037, 0.103, 0.137, 0.074, aqua);
      }
      break;
    default:
      launcher(id, p, z);
  }
}

// The street and lift need independent poses, not duplicate geometry or materials.
const cabMesh = sculpt(cab);
const driveMesh = sculpt(drive);
const bootMesh = sculpt(boot);
const cannonMesh = sculpt(cannon);
const fittings = NOZZLE_ORDER.map((id) => sculpt((p) => fitting(id, p)));
const rotorIndex = NOZZLE_ORDER.indexOf('rotary');
const rotorGeometry = {
  standard: fittings[rotorIndex].geometry,
  quad: sculpt((p) => fitting('rotary', p, 'quad')).geometry,
  octo: sculpt((p) => fitting('rotary', p, 'octo')).geometry,
};

class RailCharge extends T.Group {
  private readonly core = new T.Mesh(
    new T.IcosahedronGeometry(1, 1),
    new T.MeshBasicMaterial({ color: 0xe9ffff }),
  );
  private readonly coil = new T.Mesh(
    new T.TorusGeometry(1, 0.065, 6, 40),
    new T.MeshBasicMaterial({ color: 0x42dfff }),
  );
  private readonly outer = this.coil.clone();

  constructor() {
    super();
    this.position.z = TIP.hammer + 0.19;
    this.add(this.core, this.coil, this.outer);
    this.visible = false;
  }

  update(charge: number, reduced: boolean) {
    this.visible = charge > 0;
    if (!this.visible) return;
    this.core.scale.setScalar(0.07 + 0.28 * charge);
    this.coil.scale.setScalar(0.26 + 0.21 * charge);
    this.outer.scale.setScalar(0.98 - 0.52 * charge);
    const turn = reduced ? 0 : charge * charge * 12;
    this.coil.rotation.set(0.55, 0, 0);
    this.outer.rotation.set(-0.6, 0.45, 0);
    this.rotation.z = turn;
    this.outer.position.z = (1 - charge) * 0.56;
    this.coil.material.color.setRGB(0.05 + charge ** 4, 0.54 + 0.46 * charge, 1);
  }
}

export class RescueMech {
  readonly group = new T.Group();
  private readonly upper = cabMesh.clone();
  private readonly lower = driveMesh.clone();
  private readonly boots = [bootMesh.clone(), bootMesh.clone()];
  private readonly arm = cannonMesh.clone();
  private readonly heads = fittings.map((head) => head.clone());
  private readonly mount = new T.Group();
  private charge?: RailCharge;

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
    const rail = !leaving && p.nozzle === 'hammer' && p.mutator === 'railgun';
    const age = rail ? (p.railShot?.age ?? 1) : 1;
    const kick = reduced ? 0 : Math.max(0, 1 - age / 0.32) ** 2;
    this.mount.position.z = SOCKET - 0.48 * kick;
    this.mount.rotation.x = -0.35 * kick;
    if (rail && !this.charge) this.mount.add((this.charge = new RailCharge()));
    this.charge?.update(rail && age > 0.12 ? (p.hammerCharge ?? 0) : 0, reduced);
    const active = !leaving && p.gliding;
    const speed = active
      ? Math.min(1, Math.hypot(p.glideVelocity.x, p.glideVelocity.z) / GLIDE_MAX_SPEED)
      : 0;
    const gait = reduced || active ? 0 : stride;
    const tilt = active && !reduced ? 0.185 * speed : 0;
    const steer = active ? driveHeading(p) - this.group.rotation.y : 0;
    this.lower.rotation.y = steer;
    // Keep the gun mount locked to the reticle while the mass above the hips banks into travel.
    this.upper.rotation.set(
      tilt * Math.cos(steer) - 0.25 * kick,
      0,
      -tilt * Math.sin(steer) + 0.035 * gait,
    );
    this.upper.position.set(0, Math.abs(gait) * 0.048 - 0.07 * kick, -0.17 * kick);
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
    if (p.nozzle === 'rotary') {
      this.heads[rotorIndex].geometry = rotorGeometry[rotorHead(p.mutator)];
    }
    for (let i = 0; i < this.heads.length; i++) this.heads[i].visible = NOZZLE_ORDER[i] === p.nozzle;
  }
}
