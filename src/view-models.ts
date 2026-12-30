import type { BuildKind, District, EnemyKind } from './model';
import { palettes, tap } from './view-architecture';
import { blue, gold, ink, paper, rust, Sculpt, sculpt, water } from './view-craft';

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

function cab(p: Sculpt, enamel: number) {
  for (const x of [-0.27, 0.27]) {
    for (const z of [-0.21, 0.21]) p.part('tube', x, 0.16, z, 0.31, 0.17, 0.31, ink, 0, 0, AXLE);
    p.box(x, 0.33, 0, 0.19, 0.09, 0.78, steel);
  }
  p.part('bevel', 0, 0.44, 0, 0.57, 0.42, 0.72, enamel);
  visor(p, 0, 0.49, 0.36, 0.46, amber);
}

function barrel(p: Sculpt, x: number, y: number, z: number, width: number, length: number) {
  p.part('tube', x, y, z, width, length, width, steel, AXLE);
  p.part('tube', x, y, z + length / 2, width * 0.76, 0.05, width * 0.76, ink, AXLE);
}

function spool(p: Sculpt, y: number, z: number, rim: number) {
  p.part('tube', 0, y, z, 0.49, 0.52, 0.49, ink, 0, 0, AXLE);
  for (const x of [-0.25, 0.25]) p.part('tube', x, y, z, 0.68, 0.09, 0.68, rim, 0, 0, AXLE);
}

export const machines: Record<EnemyKind, (paint: Sculpt) => void> = {
  A01(p) {
    cab(p, red);
    for (const x of [-0.32, 0.32]) {
      p.part('box', x, 0.13, 0.06, 0.09, 0.16, 1.05, steel, -0.09);
      p.part('ridge', x, 0.75, -0.26, 0.07, 0.45, 0.48, amber);
    }
    p.box(0.44, 0.55, 0.42, 0.33, 0.13, 0.13, gold);
  },
  A02(p) {
    cab(p, copper);
    for (const x of [-0.21, 0, 0.21]) barrel(p, x, 0.81, 0.2, 0.17, 0.89);
    p.box(0, 0.94, -0.15, 0.66, 0.08, 0.23, amber);
  },
  A03(p) {
    cab(p, amber);
    for (const x of [-0.27, 0.27]) p.box(x, 0.95, 0, 0.1, 0.87, 0.19, ink);
    p.box(0, 1.32, 0, 0.7, 0.13, 0.31, gold);
    p.box(0, 1.05, 0.23, 0.44, 0.52, 0.32, steel);
    p.box(0, 0.77, 0.32, 0.54, 0.11, 0.44, slate);
  },
  A04(p) {
    cab(p, clay);
    for (const side of [-1, 1]) {
      p.box(side * 0.39, 0.8, 0.18, 0.15, 0.18, 0.93, red);
      p.box(side * 0.39, 0.57, 0.6, 0.16, 0.51, 0.12, paper);
    }
    p.box(0, 0.87, -0.22, 0.91, 0.17, 0.13, steel);
  },
  A05(p) {
    cab(p, red);
    spool(p, 0.98, -0.19, amber);
    p.box(0, 0.75, 0.32, 0.13, 0.12, 0.49, ink);
    p.box(0, 0.74, 0.58, 0.42, 0.13, 0.09, paper);
  },
  A06(p) {
    cab(p, slate);
    p.part('tube', 0, 0.86, 0, 0.26, 0.55, 0.26, amber);
    p.part('tube', 0, 1.13, 0, 1, 0.12, 1, steel);
    for (const x of [-0.22, 0, 0.22]) p.box(x, 1.2, 0, 0.09, 0.03, 0.64, ink);
  },
  A07(p) {
    cab(p, copper);
    p.box(-0.34, 0.83, 0, 0.17, 0.66, 0.21, slate);
    p.box(0.11, 1.06, 0, 1.18, 0.16, 0.13, paper);
    for (const x of [-0.34, 0.03, 0.4]) p.box(x, 1.06, 0, 0.16, 0.17, 0.14, red);
  },
  A08(p) {
    cab(p, amber);
    p.box(0, 0.88, 0, 0.15, 0.56, 0.14, steel);
    barrel(p, 0, 1.16, 0.11, 0.26, 0.85);
    p.part('tube', 0, 1.16, 0.55, 0.17, 0.05, 0.17, water, AXLE);
    p.box(0.33, 0.9, 0, 0.06, 0.84, 0.06, paper);
  },
  A09(p) {
    cab(p, red);
    p.part('tube', 0, 0.87, 0.25, 0.81, 0.13, 0.81, steel, AXLE);
    p.part('tube', 0, 0.87, 0.25, 0.34, 0.24, 0.34, gold, AXLE);
    for (const a of [-0.8, 0, 0.8]) p.part('box', 0, 0.87, 0.25, 0.88, 0.08, 0.07, ink, 0, 0, a);
  },
  A10(p) {
    cab(p, copper);
    p.part('bevel', 0, 0.92, -0.13, 0.62, 0.48, 0.59, amber);
    for (const x of [-0.32, 0.32]) p.part('tube', x, 0.5, 0.4, 0.19, 0.68, 0.19, steel, -0.44);
    p.part('tube', 0, 1.19, -0.13, 0.44, 0.08, 0.44, ink);
  },
  A11(p) {
    cab(p, red);
    for (let i = 0; i < 5; i++) barrel(p, 0, 0.91, -0.26 + i * 0.18, 0.36 + 0.085 * i, 0.14);
  },
  A12(p) {
    cab(p, clay);
    p.part('tube', 0, 0.9, 0, 0.72, 0.56, 0.72, ink);
    p.part('tube', 0, 1.19, 0, 0.66, 0.04, 0.66, red);
    p.part('tube', 0, 1.22, 0, 0.47, 0.03, 0.47, gold);
    p.part('ridge', 0, 0.95, 0.41, 0.29, 0.26, 0.37, steel);
  },
  A13(p) {
    cab(p, amber);
    for (const s of [-1, 1]) {
      p.part('box', 0, 0.76, 0.07, 0.13, 0.14, 1.2, slate, 0, s * 0.77);
      p.part('box', s * 0.34, 0.76, 0.56, 0.13, 0.19, 0.4, paper, 0, -s * 0.77);
    }
    p.part('tube', 0, 0.86, 0.07, 0.21, 0.15, 0.21, red);
  },
  A14(p) {
    cab(p, copper);
    p.part('tube', 0, 0.97, 0.03, 0.46, 0.91, 0.46, steel, 0.56);
    p.part('tube', 0, 1.32, 0.25, 0.53, 0.14, 0.53, ink, 0.56);
    p.box(-0.38, 0.69, -0.21, 0.27, 0.39, 0.39, amber);
  },
  A15(p) {
    cab(p, red);
    spool(p, 0.74, 0.44, steel);
    for (const x of [-0.35, 0.35]) p.part('box', x, 0.54, 0.26, 0.1, 0.12, 0.89, amber, -0.53);
  },
  S01(p) {
    cab(p, gunmetal);
    for (const x of [-0.3, 0, 0.3]) p.part('box', x, 0.72, 0.32, 0.21, 0.66, 0.15, copper, -0.36);
    p.box(0, 1, 0.21, 0.91, 0.11, 0.15, amber);
  },
  S02(p) {
    cab(p, steel);
    for (const s of [-1, 1]) {
      p.part('box', s * 0.36, 0.85, 0, 0.08, 0.84, 0.08, paper, 0, 0, -s * 0.6);
      p.box(s * 0.52, 1.17, 0, 0.23, 0.21, 0.12, s < 0 ? red : water);
    }
  },
  S03(p) {
    cab(p, plum);
    p.part('tube', 0, 0.93, 0, 0.61, 0.64, 0.61, copper);
    p.part('tube', 0, 1.19, 0, 0.66, 0.08, 0.66, paper);
    p.box(0, 1.34, 0, 0.55, 0.11, 0.1, red);
    barrel(p, 0, 0.9, 0.42, 0.21, 0.44);
  },
  S04(p) {
    cab(p, steel);
    p.box(0, 0.98, -0.21, 0.26, 0.73, 0.19, ink);
    p.box(0, 1.26, 0.04, 0.56, 0.15, 0.65, paper);
    p.box(0, 1.07, 0.23, 0.42, 0.25, 0.27, water);
    p.box(0, 0.91, 0.23, 0.51, 0.09, 0.34, steel);
  },
  S05(p) {
    cab(p, gunmetal);
    for (const x of [-0.35, 0.35]) {
      p.box(x, 0.62, 0, 0.16, 0.71, 0.18, steel);
      p.box(x, 0.29, 0, 0.32, 0.18, 0.66, plum);
      p.box(x, 1, 0, 0.23, 0.09, 0.26, amber);
    }
    p.box(0, 0.8, 0, 0.73, 0.13, 0.14, paper);
  },
  S06(p) {
    cab(p, plum);
    p.part('tube', 0, 0.88, 0, 0.72, 0.45, 0.72, plum);
    p.part('tube', 0, 1.12, 0, 0.75, 0.08, 0.75, paper);
    for (const s of [-1, 1]) p.part('box', s * 0.28, 1.24, 0, 0.07, 0.49, 0.07, amber, 0, 0, -s * 0.9);
  },
  S07(p) {
    cab(p, steel);
    for (const x of [-0.33, 0.33]) p.part('tube', x, 0.53, 0, 0.26, 0.86, 0.26, paper);
    p.part('tube', 0, 0.31, 0.52, 0.34, 0.94, 0.34, water, 0, 0, AXLE);
  },
  S08(p) {
    cab(p, plum);
    for (const x of [-0.42, 0.42]) p.box(x, 0.87, 0, 0.07, 0.63, 0.07, steel);
    p.part('box', 0, 1.18, 0, 1.17, 0.09, 0.87, plum, 0.18);
    for (const x of [-0.36, 0, 0.36]) p.part('box', x, 1.23, 0, 0.16, 0.02, 0.87, paper, 0.18);
  },
  S09(p) {
    cab(p, steel);
    spool(p, 0.93, 0, plum);
    p.box(0, 1.21, 0.21, 0.07, 0.08, 0.64, ink);
    p.box(0, 1.05, 0.51, 0.08, 0.37, 0.09, amber);
    p.box(0.07, 0.88, 0.51, 0.21, 0.09, 0.09, amber);
  },
  S10(p) {
    cab(p, gunmetal);
    for (const x of [-0.34, 0.34]) p.box(x, 0.95, 0, 0.14, 0.68, 0.47, plum);
    p.box(0, 1.28, 0, 0.96, 0.16, 0.58, amber);
    p.box(0, 1.28, 0.3, 0.44, 0.06, 0.04, ink);
  },
  S11(p) {
    cab(p, plum);
    p.box(-0.21, 0.99, 0, 0.08, 0.86, 0.08, paper);
    p.part('ridge', 0.08, 1.21, 0, 0.11, 0.44, 0.64, amber, 0, AXLE);
    barrel(p, 0.18, 0.81, 0.15, 0.26, 0.42);
  },
  S12(p) {
    cab(p, steel);
    for (const x of [-0.24, 0.24]) {
      p.part('tube', x, 0.85, 0, 0.23, 0.53, 0.23, plum);
      p.part('tube', x, 1.15, 0, 0.28, 0.11, 0.28, amber);
    }
    p.box(0, 1.19, 0, 0.51, 0.07, 0.08, water);
  },
  S13(p) {
    cab(p, plum);
    for (let i = 0; i < 3; i++)
      p.part('box', 0, 0.75 + i * 0.14, 0, 0.77, 0.115, 0.63, paper, 0, i * 0.21);
    p.box(0, 1.17, 0, 0.22, 0.21, 0.23, steel);
    p.box(0, 1.28, 0, 0.45, 0.09, 0.18, ink);
  },
  S14(p) {
    cab(p, gunmetal);
    p.box(0, 0.89, -0.29, 0.83, 0.26, 0.21, red);
    for (const x of [-0.31, 0.31]) {
      p.box(x, 0.89, 0, 0.21, 0.26, 0.63, red);
      p.box(x, 0.89, 0.41, 0.21, 0.26, 0.19, paper);
    }
  },
  S15(p) {
    cab(p, steel);
    p.box(0, 0.92, -0.17, 0.08, 0.71, 0.08, ink);
    for (let i = 0; i < 4; i++) {
      const diameter = 0.42 - 0.075 * i;
      p.part(
        'tube',
        0,
        1.16 - i * 0.04,
        -0.2 + i * 0.19,
        diameter,
        0.21,
        diameter,
        i % 2 ? paper : amber,
        1.78,
      );
    }
  },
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
    paint.box(0, 0.6, 0.57, 0.135, 0.11, 0.21, gunmetal);
    paint.box(0, 0.6, 0.685, 0.085, 0.064, 0.016, copper);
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

// The deck miniature and the full-sized Dozer share the same striped compactor.
export const rollerDrum = sculpt((paint) => {
  const dark = 0x18202d;
  const yellow = 0xffd344;
  paint.part('tube', 0, 0.37, 0.86, 0.7, 1.38, 0.7, dark, 0, 0, AXLE);
  for (let i = -1; i <= 1; i++)
    paint.part('tube', i * 0.42, 0.37, 0.86, 0.73, 0.21, 0.73, yellow, 0, 0, AXLE);
  for (const side of [-1, 1]) {
    paint.part('box', side * 0.72, 0.37, 0.62, 0.09, 0.16, 0.64, steel, -0.07);
    paint.part('tube', side * 0.72, 0.37, 0.86, 0.42, 0.095, 0.42, red, 0, 0, AXLE);
    paint.part('tube', side * 0.78, 0.37, 0.86, 0.22, 0.06, 0.22, yellow, 0, 0, AXLE);
  }
});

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
  cabinet(paint) {
    paint.part('bevel', 0, 0.075, 0, 0.84, 0.15, 0.68, ink);
    paint.box(0, 0.35, 0, 0.63, 0.47, 0.42, blue);
    paint.box(0, 0.35, 0.22, 0.52, 0.36, 0.045, 0x57b0f2);
    paint.box(0.18, 0.35, 0.255, 0.06, 0.17, 0.045, gold);
    paint.box(0, 0.59, 0, 0.71, 0.08, 0.5, ink);
    for (const x of [-0.19, 0.19]) {
      paint.part('tube', x, 0.7, 0, 0.16, 0.16, 0.16, paper);
      paint.part('tube', x, 0.73, 0, 0.21, 0.05, 0.21, 0x57b0f2);
      paint.part('bevel', x, 0.817, 0, 0.14, 0.083, 0.14, amber);
    }
  },
};

export function van(paint: Sculpt, district: District) {
  const { vehicle, trim, reflection, glass, sign: beacon } = palettes[district];
  paint.box(0, 0.45, 0, 1.35, 0.21, 2.55, slate);
  paint.box(0, 0.81, 0.699, 1.3, 0.65, 1.23, vehicle);
  paint.box(0, 1.16, 0.55, 1.21, 0.47, 0.85, reflection);
  paint.part('box', 0, 1.197, 0.98, 1.058, 0.323, 0.06, glass, -0.21);
  paint.box(0, 1.174, -0.53, 1.29, 1.33, 1.47, trim);
  paint.box(0, 1.81, -0.54, 1.455, 0.124, 1.51, vehicle);
  paint.box(0.649, 1.176, -0.27, 0.029, 1.12, 0.86, ink);
  paint.box(0.683, 1.192, -1.087, 0.086, 1.23, 0.39, trim);
  paint.box(0.728, 0.93, -1.08, 0.036, 0.28, 0.386, vehicle);
  paint.box(-0.706, 1.174, -0.53, 0.081, 1.3, 1.47, trim);
  paint.box(-0.751, 0.93, -0.525, 0.037, 0.28, 1.481, vehicle);
  paint.box(-0.756, 1.292, -0.55, 0.031, 0.103, 0.756, steel);
  paint.box(0, 1.884, -0.045, 0.54, 0.061, 0.19, slate);
  paint.part('bevel', 0, 1.946, -0.045, 0.45, 0.104, 0.142, beacon);
  paint.box(0, 0.927, -1.275, 1.359, 0.25, 0.041, vehicle);
  paint.box(0, 1.342, -1.281, 0.034, 0.652, 0.047, steel);
  for (const sign of [-1, 1]) {
    paint.box(sign * 0.66, 1.179, 0.649, 0.031, 0.26, 0.42, glass);
    paint.box(sign * 0.66, 0.842, 0.65, 0.03, 0.038, 0.155, steel);
    paint.box(sign * 0.452, 0.727, 1.321, 0.239, 0.13, 0.054, gold);
    paint.box(sign * 0.53, 0.71, -1.287, 0.156, 0.11, 0.065, red);
  }
  paint.box(0, 0.638, 1.335, 0.451, 0.093, 0.045, slate);
}

export function vanHatch(paint: Sculpt, district: District) {
  const { vehicle, trim } = palettes[district];
  paint.box(0.693, 1.174, -0.344, 0.089, 1.211, 1.104, trim);
  paint.box(0.743, 0.93, -0.344, 0.037, 0.28, 1.104, vehicle);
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
