import type { BuildKind, EnemyKind } from './model';
import { tap } from './view-architecture';
import { blue, gold, ink, paper, rust, Sculpt, shade, water } from './view-craft';

const steel = 0x7d9694;
const amber = 0xffc364;
const slate = 0x434d52;
const copper = 0xba6c46;
const plum = 0x7b4c6c;
const voidColor = 0x203539;
const clay = 0xc36c4c;
const red = 0xc65b43;
const gunmetal = 0x465854;
const AXLE = Math.PI / 2;

function visor(paint: Sculpt, x: number, y: number, z: number, width: number, color: number) {
  paint.box(x, y, z, width, 0.15, 0.043, voidColor);
  for (const sign of [-1, 1])
    paint.box(x + width * 0.23 * sign, y + 0.002, z + 0.027, width * 0.2, 0.048, 0.017, color);
}

function tracks(paint: Sculpt, width: number, length: number, metal: number) {
  for (const side of [-1, 1]) {
    const x = width * 0.38 * side;
    paint.box(x, 0.203, 0, width * 0.31, 0.383, length, slate);
    for (let k = -3; k <= 3; k++) {
      const z = k * length * 0.126;
      paint.box(x, 0.403, z, width * 0.32, 0.048, 0.077, steel);
      paint.part(
        'tube',
        x + 0.158 * side,
        0.205,
        z,
        0.13,
        0.047,
        0.13,
        k % 2 ? metal : slate,
        0,
        0,
        AXLE,
      );
    }
  }
}

export const machines: Record<EnemyKind, (paint: Sculpt) => void> = {
  courier(paint) {
    // A low delivery bot on outboard inline wheels, with a bright swept-back pennant.
    for (const sign of [-1, 1]) {
      paint.box(sign * 0.26, 0.17, 0, 0.1, 0.13, 0.65, slate);
      for (const z of [-0.24, 0.23])
        paint.part('tube', sign * 0.28, 0.14, z, 0.24, 0.12, 0.24, ink, 0, 0, AXLE);
      paint.part('box', sign * 0.19, 0.45, -0.15, 0.1, 0.13, 0.48, gold, -0.19);
    }
    paint.part('bevel', 0, 0.35, 0.07, 0.49, 0.32, 0.67, 0xfa7051, 0.11);
    paint.part('box', 0, 0.57, -0.06, 0.37, 0.17, 0.39, paper, 0.12);
    visor(paint, 0, 0.39, 0.378, 0.36, 0x9dffff);
    paint.part('box', -0.16, 0.73, -0.23, 0.035, 0.65, 0.035, steel, -0.24);
    paint.part('ridge', -0.16, 0.96, -0.36, 0.06, 0.21, 0.31, 0xff613d, 0, Math.PI);
  },
  clerk(paint) {
    for (const x of [-0.21, 0.21]) {
      paint.box(x, 0.14, 0.06, 0.235, 0.27, 0.33, gunmetal);
      paint.box(x, 0.08, 0.22, 0.245, 0.12, 0.18, steel);
    }
    paint.box(0, 0.47, 0, 0.62, 0.46, 0.42, red);
    paint.box(0, 0.83, 0, 0.62, 0.3, 0.49, clay);
    visor(paint, 0, 0.86, 0.257, 0.49, amber);
    paint.box(-0.16, 1.022, -0.105, 0.042, 0.18, 0.042, ink);
    paint.part('ball', -0.16, 1.113, -0.105, 0.088, 0.09, 0.088, red);
    paint.part('box', 0, 0.485, 0.34, 0.41, 0.465, 0.065, paper, -0.32, 0, -0.12);
    for (let i = 0; i < 3; i++)
      paint.box(-0.027, 0.48 + i * 0.061, 0.392 - i * 0.023, 0.235, 0.018, 0.014, copper);
  },
  sludge(paint) {
    // A compact tracked utility hauler. The banded reservoir and rear spray bar read from above.
    for (const side of [-1, 1]) {
      const x = side * 0.37;
      paint.part('bevel', x, 0.16, -0.02, 0.26, 0.3, 0.97, slate);
      for (let i = -3; i <= 3; i++) {
        paint.box(x, 0.32, i * 0.124 - 0.035, 0.244, 0.048, 0.072, steel);
      }
      for (const z of [-0.32, 0.27])
        paint.part('tube', x + side * 0.117, 0.156, z, 0.19, 0.043, 0.19, gunmetal, 0, 0, AXLE);
      paint.box(x, 0.386, -0.04, 0.28, 0.084, 0.95, plum);
    }

    paint.part('bevel', 0, 0.343, 0, 0.68, 0.31, 0.95, gunmetal);
    paint.part('box', 0, 0.497, 0.313, 0.61, 0.31, 0.36, plum, -0.11);
    paint.box(0, 0.405, 0.516, 0.74, 0.094, 0.07, slate);
    visor(paint, 0, 0.527, 0.493, 0.43, 0xffe890);
    for (const x of [-0.279, 0.279]) paint.box(x, 0.52, 0.504, 0.071, 0.065, 0.055, 0xc3eeec);

    const tank = 0xab6980;
    paint.box(0, 0.47, -0.211, 0.59, 0.07, 0.54, ink);
    paint.part('tube', 0, 0.688, -0.206, 0.464, 0.66, 0.467, tank, 0, 0, AXLE);
    for (const side of [-1, 1]) {
      paint.part('tube', side * 0.215, 0.688, -0.206, 0.481, 0.071, 0.486, steel, 0, 0, AXLE);
      paint.part('tube', side * 0.333, 0.688, -0.206, 0.288, 0.048, 0.284, slate, 0, 0, AXLE);
      paint.box(side * 0.34, 0.47, -0.46, 0.124, 0.11, 0.16, gold);
    }
    paint.part('tube', -0.11, 0.916, -0.202, 0.142, 0.082, 0.142, ink);
    paint.box(0.083, 0.904, -0.2, 0.165, 0.03, 0.164, gold);
    for (const x of [0.031, 0.104])
      paint.part('box', x, 0.923, -0.2, 0.028, 0.01, 0.157, gunmetal, 0, -0.46);

    paint.box(0, 0.29, -0.49, 0.49, 0.12, 0.145, slate);
    for (const x of [-0.163, 0.163]) {
      paint.part('tube', x, 0.275, -0.579, 0.121, 0.154, 0.126, copper, AXLE);
      paint.part('tube', x, 0.275, -0.662, 0.086, 0.021, 0.086, ink, AXLE);
    }
  },
  dozer(paint) {
    tracks(paint, 1.08, 1.19, copper);
    paint.box(0, 0.51, 0, 0.68, 0.47, 0.83, copper);
    paint.box(0, 0.77, -0.16, 0.53, 0.29, 0.57, 0xc9a060);
    visor(paint, 0, 0.79, 0.135, 0.46, amber);
    paint.box(-0.25, 0.92, -0.33, 0.1, 0.25, 0.1, slate);
    paint.part('box', 0, 0.315, 0.662, 1.31, 0.34, 0.23, gunmetal, -0.14);
    paint.box(0, 0.18, 0.799, 1.36, 0.088, 0.17, steel);
    for (let i = -2; i < 3; i++)
      paint.part('box', i * 0.23, 0.327, 0.782, 0.114, 0.26, 0.023, gold, -0.14, 0, -0.37);
  },
  inspector(paint) {
    for (const x of [-0.176, 0.176]) {
      paint.box(x, 0.17, 0, 0.172, 0.29, 0.17, slate);
      paint.box(x, 0.067, 0.117, 0.218, 0.12, 0.252, steel);
    }
    paint.part('bevel', 0, 0.62, 0, 0.63, 0.67, 0.46, plum);
    paint.box(0, 0.69, 0.218, 0.48, 0.24, 0.04, 0xb46c87);
    paint.part('ball', 0, 1.085, 0, 0.456, 0.438, 0.425, slate);
    visor(paint, 0, 1.095, 0.196, 0.39, amber);
    paint.part('bevel', 0, 1.28, 0, 0.57, 0.091, 0.51, plum);
    paint.box(0.35, 0.786, 0.254, 0.119, 0.34, 0.14, steel);
    paint.part('box', 0.31, 0.84, 0.346, 0.27, 0.423, 0.074, paper, -0.14, 0, -0.2);
    paint.box(0.33, 1.011, 0.412, 0.118, 0.068, 0.031, slate);
  },
  drone(paint) {
    paint.part('ball', 0, 0.35, 0, 0.66, 0.35, 0.64, 0xb5805f);
    paint.part('bevel', 0, 0.493, 0, 0.46, 0.17, 0.46, ink);
    for (const side of [-1, 1]) {
      paint.box(side * 0.37, 0.373, 0, 0.43, 0.079, 0.13, slate);
      paint.part('tube', side * 0.56, 0.411, 0, 0.46, 0.17, 0.46, 0xb1916e);
      paint.part('tube', side * 0.56, 0.505, 0, 0.35, 0.034, 0.35, slate);
    }
    paint.box(0, 0.106, 0, 0.37, 0.213, 0.37, plum);
    visor(paint, 0, 0.347, 0.32, 0.32, amber);
  },
  replicator(paint) {
    tracks(paint, 1.17, 1.2, plum);
    paint.box(0, 0.795, 0, 1.19, 1.01, 1.05, plum);
    paint.box(0, 1.295, 0, 1.24, 0.19, 1.11, 0xb0838b);
    paint.box(0, 0.81, 0.546, 0.79, 0.733, 0.11, slate);
    paint.box(0, 0.78, 0.612, 0.604, 0.513, 0.032, 0xf0af6c);
    paint.box(0, 0.82, 0.64, 0.48, 0.393, 0.02, voidColor);
    paint.part('rock', 0, 0.82, 0.666, 0.258, 0.253, 0.13, amber, 0, 0, 0.35);
    for (const side of [-1, 1]) {
      for (let i = -1; i <= 1; i++) paint.box(side * 0.607, 0.89, i * 0.229, 0.031, 0.45, 0.092, gold);
    }
  },
  permit(paint) {
    tracks(paint, 1.55, 1.45, red);
    paint.box(0, 0.77, 0, 1.41, 0.89, 1.36, red);
    paint.box(0, 1.27, 0, 1.54, 0.28, 1.43, paper);
    paint.box(-0.35, 1.66, -0.36, 0.55, 0.81, 0.52, clay);
    visor(paint, 0, 1.072, 0.707, 1.075, gold);
    for (let k = -2; k <= 2; k++) paint.box(k * 0.189, 0.66, 0.711, 0.089, 0.29, 0.041, 0x8e473a);
  },
  fund(paint) {
    tracks(paint, 1.72, 1.59, copper);
    paint.part('bevel', 0, 1.02, 0, 1.65, 1.25, 1.55, 0x5f5b77, 0, Math.PI / 8);
    paint.part('bevel', 0, 1.64, 0, 1.82, 0.12, 1.65, 0xad9385, 0, Math.PI / 8);
    paint.part('tube', 0, 1.76, 0, 1.34, 0.18, 1.25, gold);
    paint.part('tube', 0, 1.868, 0, 0.93, 0.058, 0.89, 0xc98142);
    paint.part('rock', 0, 2.0, 0, 0.63, 0.32, 0.6, amber);
    paint.part('bevel', 0, 1.05, 0.72, 0.88, 0.22, 0.88, slate, AXLE);
  },
  market(paint) {
    tracks(paint, 2.04, 1.79, 0xa15143);
    paint.box(0, 0.53, 0, 1.77, 0.44, 1.63, rust);
    paint.box(0, 1.27, -0.08, 1.66, 1.3, 1.37, 0xbcb2a2);
    paint.box(0, 1.96, -0.09, 1.77, 0.19, 1.44, rust);
    paint.part('ridge', 0, 2.045, -0.1, 1.84, 0.31, 1.56, 0x9b4339, 0, AXLE);
    for (const sign of [-1, 1]) {
      paint.box(sign * 0.64, 1.3, 0.643, 0.19, 1.24, 0.24, paper);
      paint.box(sign * 0.86, 0.79, 0.31, 0.24, 0.38, 1.0, copper);
    }
    visor(paint, 0, 1.713, 0.633, 0.91, 0xff8355);
    paint.part('bevel', 0, 1.06, 0.613, 0.68, 0.46, 0.14, ink);
    paint.box(0, 1.06, 0.696, 0.52, 0.32, 0.036, blue);
    for (const x of [-0.15, 0, 0.15]) paint.box(x, 1.06, 0.722, 0.079, 0.22, 0.024, water);
  },
  developer(paint) {
    tracks(paint, 1.55, 1.65, slate);
    paint.box(0, 0.53, 0, 1.32, 0.34, 1.51, ink);
    paint.part('bevel', -0.19, 0.91, -0.16, 1.13, 0.57, 0.92, gold);
    paint.box(-0.2, 1.105, 0.31, 0.75, 0.21, 0.057, voidColor);
    paint.box(-0.45, 1.11, 0.345, 0.09, 0.092, 0.029, water);
    paint.box(0.52, 0.84, -0.39, 0.43, 0.42, 0.78, copper);
    paint.part('tube', 0, 1.22, 0, 0.58, 0.17, 0.58, slate);
    paint.part('bevel', 0, 1.34, 0, 0.46, 0.25, 0.45, gold);
    for (const x of [-0.44, 0, 0.44])
      paint.part('box', x, 0.56, 0.767, 0.16, 0.17, 0.04, gold, 0, 0, -0.38);
  },
};

export function permitStamp(paint: Sculpt) {
  paint.part('box', -0.35, 2.021, 0.24, 0.23, 0.22, 1.32, copper, -0.23);
  paint.part('tube', -0.35, 1.817, 0.852, 0.137, 0.33, 0.137, slate);
  paint.box(-0.35, 1.62, 0.852, 0.47, 0.17, 0.49, ink);
  paint.box(-0.35, 1.545, 0.852, 0.43, 0.057, 0.47, red);
}

export function fundVault(paint: Sculpt) {
  paint.part('tube', 0, 0, 0, 0.68, 0.095, 0.68, copper, AXLE);
  paint.part('tube', 0, 0, 0.07, 0.22, 0.134, 0.22, amber, AXLE);
  for (let i = 0; i < 4; i++)
    paint.part('box', 0, 0, 0.058, 0.65, 0.041, 0.063, paper, 0, 0, (i * Math.PI) / 4);
}

export function marketStamp(paint: Sculpt) {
  paint.box(0, 1.4, 0.8, 0.28, 0.72, 0.29, slate);
  paint.box(0, 1.06, 0.98, 1.2, 0.35, 0.61, red);
  paint.box(0, 0.877, 0.98, 1.26, 0.069, 0.62, 0x783e3c);
  for (let i = -2; i <= 2; i++)
    paint.part('box', i * 0.22, 1.06, 1.293, 0.113, 0.26, 0.021, gold, 0, 0, -0.38);
}

export function developerBoom(paint: Sculpt) {
  paint.box(0, 0.098, 0.49, 0.23, 0.073, 1.08, gold);
  paint.box(0, -0.098, 0.49, 0.23, 0.073, 1.08, gold);
  for (let n = 0; n < 4; n++)
    paint.part('box', 0, 0, n * 0.25 + 0.095, 0.19, 0.055, 0.31, copper, 0.58 * (n % 2 ? -1 : 1));
  paint.part('tube', 0, 0, 0.99, 0.25, 0.28, 0.25, slate, 0, 0, AXLE);
}

export function craneCable(paint: Sculpt) {
  paint.box(0, -0.5, 0, 0.029, 1, 0.029, ink);
}

export function craneHook(paint: Sculpt) {
  paint.part('bevel', 0, -0.052, 0, 0.25, 0.12, 0.24, gold);
  for (const x of [-0.076, 0.076])
    paint.part('box', x, -0.16, 0.015, 0.056, 0.17, 0.095, slate, 0, 0, x * -4.8);
}

export const equipment: Record<BuildKind, (paint: Sculpt) => void> = {
  planter(paint) {
    paint.box(0, 0.19, 0, 0.82, 0.37, 0.77, 0xb97756);
    paint.box(0, 0.377, 0, 0.91, 0.104, 0.85, 0xd89562);
    paint.box(0, 0.432, 0, 0.73, 0.028, 0.65, 0x755643);
    for (const [x, z, h] of [
      [-0.22, 0.15, 0.27],
      [0.21, 0.09, 0.38],
      [0.03, -0.19, 0.45],
    ]) {
      paint.part('rock', x, 0.48 + h * 0.37, z, 0.35, h, 0.34, 0x70a46b, 0.32, x * 4);
      paint.part('rock', x, 0.53 + h * 0.66, z, 0.13, 0.14, 0.12, h > 0.4 ? gold : red);
    }
  },
  barrier(paint) {
    paint.box(0, 0.11, 0, 0.94, 0.22, 0.85, gunmetal);
    paint.box(0, 0.4, 0, 0.88, 0.48, 0.34, 0x666d63);
    paint.box(0, 0.64, 0, 0.91, 0.075, 0.37, steel);
    for (const side of [-1, 1]) {
      paint.box(0, 0.46, side * 0.179, 0.81, 0.253, 0.042, slate);
      for (let row = -1; row < 2; row++)
        paint.part('box', row * 0.25, 0.457, side * 0.207, 0.116, 0.248, 0.028, gold, 0, 0, -0.37);
    }
  },
  sprinkler(paint) {
    paint.part('bevel', 0, 0.1, 0, 0.76, 0.2, 0.76, slate);
    paint.part('tube', 0, 0.348, 0, 0.22, 0.48, 0.22, blue);
    paint.part('bevel', 0, 0.575, 0, 0.42, 0.16, 0.33, water);
    paint.box(0, 0.553, 0, 0.59, 0.08, 0.115, ink);
    paint.box(0, 0.59, 0, 0.61, 0.061, 0.14, blue);
  },
  tap: (paint) => tap(paint, { x: 0, z: 0 }),
};

export function caretaker(paint: Sculpt) {
  paint.part('bevel', 0, 0.765, -0.035, 0.56, 0.48, 0.39, 0x2167a2);
  paint.box(0, 0.631, 0.137, 0.5, 0.081, 0.092, 0x88aeb2);
  paint.box(0, 0.858, 0.147, 0.39, 0.07, 0.081, gold);
  paint.part('ball', 0, 1.085, 0.015, 0.42, 0.394, 0.37, 0xa76b53);
  paint.part('bevel', 0, 1.23, 0.005, 0.492, 0.215, 0.44, 0xe7d889);
  paint.part('bevel', 0, 1.147, 0.065, 0.548, 0.06, 0.508, gold);
  paint.part('box', 0, 1.074, 0.146, 0.262, 0.12, 0.064, ink, -0.12);
  paint.box(-0.289, 0.728, 0.073, 0.16, 0.343, 0.181, blue);
  paint.box(0.297, 0.795, 0.168, 0.17, 0.17, 0.33, blue);
  paint.box(0.223, 0.827, 0.387, 0.17, 0.16, 0.19, 0xab7256);
  paint.part('tube', 0.2, 0.856, 0.449, 0.095, 0.32, 0.095, ink, AXLE);
  paint.part('tube', 0.2, 0.856, 0.55, 0.157, 0.11, 0.157, steel, AXLE);
  paint.part('tube', 0.2, 0.856, 0.606, 0.128, 0.045, 0.128, water, AXLE);
  paint.box(0, 0.757, -0.29, 0.42, 0.52, 0.23, ink);
  for (const x of [-0.107, 0.107]) paint.part('bevel', x, 0.791, -0.375, 0.225, 0.51, 0.245, 0x388aba);
  paint.box(0, 0.938, -0.505, 0.33, 0.085, 0.027, paper);
  paint.part('tube', 0, 0.621, -0.421, 0.37, 0.155, 0.37, ink, AXLE);
  paint.part('tube', 0, 0.621, -0.515, 0.261, 0.048, 0.261, 0x5badcb, AXLE);
}

export function workerLeg(paint: Sculpt) {
  paint.box(0, -0.131, 0, 0.183, 0.29, 0.211, 0x314d67);
  paint.box(0, -0.34, 0.077, 0.212, 0.163, 0.32, 0x273b42);
  paint.box(0, -0.397, 0.104, 0.228, 0.065, 0.315, shade(ink, 0.72));
}

const neighbors = [
  { coat: 0x7d596a, scarf: 0xf0bc68, skin: 0x9f6b51, hair: 0x302a31 },
  { coat: 0x397d75, scarf: 0xf0d6aa, skin: 0xd79c75, hair: 0x5e4937 },
  { coat: 0xa66447, scarf: 0x78b7b9, skin: 0x875648, hair: 0x2d2929 },
] as const;

export function neighbor(paint: Sculpt, index: number) {
  const { coat, scarf, skin, hair } = neighbors[index % neighbors.length];
  for (const side of [-1, 1]) {
    const x = side * 0.12;
    paint.box(x, 0.226, 0, 0.16, 0.39, 0.16, slate);
    paint.part('bevel', x, 0.061, 0.06, 0.173, 0.118, 0.25, ink);
    paint.part('box', side * 0.253, 0.62, 0.027, 0.126, 0.3, 0.16, coat, -0.12, 0, side * 0.13);
    paint.part('ball', side * 0.273, 0.46, 0.065, 0.12, 0.143, 0.13, skin);
  }
  paint.part('bevel', 0, 0.618, 0, 0.456, 0.467, 0.29, coat);
  paint.part('tube', 0, 0.824, 0, 0.289, 0.106, 0.267, scarf);
  paint.box(0.066, 0.729, 0.152, 0.103, 0.164, 0.041, scarf);
  paint.part('ball', 0, 0.988, 0.013, 0.326, 0.345, 0.294, skin);
  paint.part('ball', 0, 1.087, -0.033, 0.333, 0.205, 0.27, hair);
  paint.box(-0.066, 0.993, 0.146, 0.037, 0.029, 0.014, hair);
  paint.box(0.066, 0.993, 0.146, 0.037, 0.029, 0.014, hair);
}

export function van(paint: Sculpt) {
  paint.box(0, 0.45, 0, 1.35, 0.21, 2.55, slate);
  paint.box(0, 0.81, 0.699, 1.3, 0.65, 1.23, blue);
  paint.box(0, 1.16, 0.55, 1.21, 0.47, 0.85, 0x358db0);
  paint.part('box', 0, 1.197, 0.98, 1.058, 0.323, 0.06, ink, -0.21);
  paint.box(0, 1.174, -0.53, 1.29, 1.33, 1.47, paper);
  paint.box(0, 1.81, -0.54, 1.455, 0.124, 1.51, 0xe0d4b8);
  paint.box(0.649, 1.176, -0.27, 0.029, 1.12, 0.86, ink);
  paint.box(0.683, 1.192, -1.087, 0.086, 1.23, 0.39, paper);
  paint.box(0.728, 0.93, -1.08, 0.036, 0.28, 0.386, blue);
  paint.box(-0.706, 1.174, -0.53, 0.081, 1.3, 1.47, paper);
  paint.box(-0.751, 0.93, -0.525, 0.037, 0.28, 1.481, blue);
  paint.box(-0.756, 1.292, -0.55, 0.031, 0.103, 0.756, steel);
  paint.box(0, 1.884, -0.045, 0.54, 0.061, 0.19, slate);
  paint.part('bevel', 0, 1.946, -0.045, 0.45, 0.104, 0.142, gold);
  paint.box(0, 0.927, -1.275, 1.359, 0.25, 0.041, blue);
  paint.box(0, 1.342, -1.281, 0.034, 0.652, 0.047, steel);
  for (const sign of [-1, 1]) {
    paint.box(sign * 0.66, 1.179, 0.649, 0.031, 0.26, 0.42, ink);
    paint.box(sign * 0.66, 0.842, 0.65, 0.03, 0.038, 0.155, steel);
    paint.box(sign * 0.452, 0.727, 1.321, 0.239, 0.13, 0.054, gold);
    paint.box(sign * 0.53, 0.71, -1.287, 0.156, 0.11, 0.065, red);
  }
  paint.box(0, 0.638, 1.335, 0.451, 0.093, 0.045, slate);
}

export function vanHatch(paint: Sculpt) {
  paint.box(0.693, 1.174, -0.344, 0.089, 1.211, 1.104, paper);
  paint.box(0.743, 0.93, -0.344, 0.037, 0.28, 1.104, blue);
  paint.box(0.744, 1.291, -0.35, 0.029, 0.103, 0.59, steel);
  paint.box(0.763, 1.291, -0.105, 0.034, 0.103, 0.09, ink);
}

export function vanWheel(paint: Sculpt) {
  paint.part('tube', 0, 0, 0, 0.53, 0.22, 0.53, ink, 0, 0, AXLE);
  for (const side of [-1, 1]) {
    paint.part('tube', 0.119 * side, 0, 0, 0.28, 0.043, 0.28, steel, 0, 0, AXLE);
    for (let i = 0; i < 3; i++)
      paint.part('box', 0.143 * side, 0, 0, 0.02, 0.23, 0.025, slate, (i * Math.PI) / 3);
  }
}
