import { gold, type Sculpt } from './view-craft';

const axle = Math.PI / 2;
const iron = 0x18202d;
const rubber = 0x101421;
const slate = 0x394659;
const steel = 0x8798ab;
const ivory = 0xfff1ca;
const safety = 0xffb21c;
const ochre = 0xbd5813;
const lacquer = 0xe31928;
const wine = 0x770f28;
const sides = [-1, 1];

export function crawler(p: Sculpt) {
  p.box(0, 0.41, 0, 0.69, 0.76, 2.43, rubber);
  for (const end of sides) {
    p.part('tube', 0, 0.41, end * 1.19, 0.77, 0.69, 0.77, rubber, 0, 0, axle);
    for (let i = 1; i < 6; i++) {
      const a = (i * Math.PI) / 6;
      const z = end * (1.19 + 0.37 * Math.sin(a));
      p.part('box', 0, 0.41 + 0.37 * Math.cos(a), z, 0.75, 0.085, 0.15, slate, end * a);
    }
  }
  for (let i = -2; i <= 2; i++) {
    const z = i * 0.595;
    p.part('tube', 0, 0.41, z, 0.57, 0.72, 0.57, slate, 0, 0, axle);
    p.part('tube', 0, 0.41, z, 0.42, 0.75, 0.42, i % 2 ? steel : safety, 0, 0, axle);
    p.part('tube', 0, 0.41, z, 0.2, 0.77, 0.2, iron, 0, 0, axle);
  }
}

export const LINK = 0.266;
export function links(p: Sculpt) {
  for (let i = -4; i <= 4; i++) {
    p.box(0, 0.803, i * LINK, 0.75, 0.08, 0.203, slate);
    p.box(0, 0.855, i * LINK, 0.71, 0.04, 0.073, steel);
  }
}

export function deck(p: Sculpt) {
  p.part('bevel', 0, 0.93, 0, 2.08, 0.28, 2.27, slate);
  p.box(0, 1.11, -0.15, 2.32, 0.23, 2.54, ochre);
  p.box(0, 1.24, -0.66, 2.39, 0.26, 1.48, iron);
  p.box(0, 1.5, -0.63, 2.04, 0.45, 1.3, slate);
  p.box(0, 1.36, 0.61, 1.93, 0.4, 1.24, safety);
  p.box(0, 1.28, 1.29, 1.92, 0.24, 0.2, iron);
  for (const s of sides) {
    p.box(s * 0.72, 1.29, 1.4, 0.32, 0.13, 0.06, ivory);
    p.box(s * 0.82, 1.54, -1.44, 0.18, 0.8, 0.18, steel);
    p.box(s * 0.82, 1.9, -1.61, 0.2, 0.24, 0.56, iron);
    p.box(s * 1.11, 1.45, -0.6, 0.18, 0.35, 1.24, ochre);
  }
  // Stack and heat shield opposite the hydraulic shoulder.
  p.part('tube', -1.04, 1.61, 0.21, 0.27, 1, 0.27, slate);
  p.part('tube', -1.04, 1.78, 0.21, 0.32, 0.37, 0.32, steel);
  p.part('tube', -1.04, 2.1, 0.21, 0.2, 0.09, 0.2, rubber);
  p.part('tube', 1.14, 1.29, 0.21, 0.54, 0.58, 0.54, iron, 0, 0, axle);
  p.part('tube', 1.41, 1.29, 0.21, 0.35, 0.1, 0.35, safety, 0, 0, axle);
}

// Cab, mask and jaw are sculpted upright and raked together toward the street camera.
export function cab(p: Sculpt) {
  p.box(0, 0, -0.34, 1.83, 1.54, 0.54, iron);
  p.box(0, 0, -0.08, 1.65, 1.34, 0.12, 0x122e48);
  p.box(0, 0.69, -0.03, 1.87, 0.13, 0.22, safety);
  p.box(0, 0, -0.01, 0.064, 1.35, 0.06, slate);
  for (const s of sides) {
    p.box(s * 0.86, 0, -0.055, 0.092, 1.35, 0.15, ochre);
    p.part('box', s * 0.4, 0.23, -0.013, 0.11, 0.78, 0.01, 0x33637c, 0, 0, -0.52);
  }
}

export function oni(p: Sculpt) {
  p.part('bevel', 0, 0.04, 0.08, 1.58, 0.3, 1.35, wine, axle);
  p.part('bevel', 0, 0.12, 0.14, 1.56, 0.27, 1.14, lacquer, axle);
  p.part('rock', 0, -0.075, 0.34, 0.38, 0.47, 0.38, 0xff4930);
  p.part('rock', 0, 0.48, 0.272, 0.2, 0.34, 0.13, gold);
  for (const s of sides) {
    // Swept red tips with gold ferrules. The roots flare beyond the glass.
    p.part('bevel', s * 0.62, 0.54, 0.18, 0.46, 0.35, 0.43, gold, 0.18, 0, -s * 0.72);
    p.part('bevel', s * 0.83, 0.84, 0.24, 0.36, 0.58, 0.36, lacquer, 0.12, 0, -s * 0.56);
    p.part('ridge', s * 0.96, 1.18, 0.27, 0.34, 0.78, 0.28, 0xff3426, -0.12, 0, s * 0.15);
    p.part('rock', s * 0.56, -0.13, 0.21, 0.55, 0.4, 0.35, lacquer, 0, 0, s * 0.3);
    p.part('box', s * 0.365, 0.12, 0.27, 0.59, 0.255, 0.12, rubber, 0, 0, s * 0.32);
    p.part('box', s * 0.355, 0.128, 0.339, 0.41, 0.113, 0.047, 0x71212b, 0, 0, s * 0.32);
    p.part('box', s * 0.36, 0.29, 0.34, 0.65, 0.117, 0.15, lacquer, 0, 0, s * 0.39);
    p.part('box', s * 0.119, -0.15, 0.447, 0.104, 0.063, 0.04, wine, 0, 0, -s * 0.4);
    p.part('ridge', s * 0.354, -0.24, 0.39, 0.169, 0.34, 0.16, ivory, -0.26, 0, Math.PI - s * 0.24);
  }
  p.part('tube', 0, -0.49, 0.12, 0.78, 0.18, 0.56, rubber, axle);
}

export function fireEyes(p: Sculpt) {
  for (const s of sides) {
    const x = s * 0.355;
    p.part('box', x, 0.128, 0.374, 0.51, 0.19, 0.06, 0xff4205, 0, 0, s * 0.32);
    p.part('box', x, 0.128, 0.413, 0.37, 0.105, 0.055, 0xfff3a5, 0, 0, s * 0.32);
    p.part('ridge', s * 0.53, 0.19, 0.39, 0.16, 0.25, 0.11, 0xff8e12, 0.36, 0, -s * 0.72);
  }
}

export function jaw(p: Sculpt) {
  p.part('bevel', 0, 0, 0.22, 1.05, 0.28, 0.38, wine, axle);
  p.box(0, -0.05, 0.32, 0.68, 0.19, 0.16, lacquer);
  for (const s of sides) {
    p.part('ridge', s * 0.437, 0.02, 0.368, 0.19, 0.32, 0.15, ivory, 0.2, 0, -s * 0.45);
    p.box(s * 0.135, 0.075, 0.343, 0.16, 0.116, 0.085, ivory);
  }
}

export function burner(p: Sculpt) {
  p.part('tube', 0, 0, 0, 0.55, 0.1, 0.44, 0xff4810, axle);
  p.part('tube', 0, 0, 0.051, 0.4, 0.06, 0.3, 0xffdf43, axle);
  p.part('tube', 0, 0, 0.092, 0.25, 0.04, 0.17, ivory, axle);
}

// One half, mirrored across the service seam. Its local origin is the ejection pivot.
export function bonnet(p: Sculpt) {
  p.box(0, -0.05, 0, 1.1, 0.49, 1.52, ochre);
  p.box(0, 0.14, 0, 1.1, 0.25, 1.52, safety);
  p.box(0.53, -0.052, 0, 0.13, 0.46, 1.32, safety);
  p.box(-0.09, 0.271, -0.035, 0.64, 0.025, 1.12, iron);
  for (let i = -2; i <= 2; i++) {
    p.part('box', -0.09, 0.303, i * 0.19 - 0.04, 0.56, 0.08, 0.084, slate, 0.37);
    p.part('box', 0.39, 0.269, i * 0.24, 0.21, 0.026, 0.115, iron, 0, -0.55);
  }
  for (const s of sides) p.box(-0.36, 0.274, s * 0.657, 0.23, 0.05, 0.083, ivory);
}

export function oxidation(p: Sculpt) {
  for (let i = 0; i < 18; i++) {
    const x = Math.sin(i * 83) * 0.386;
    const z = Math.cos(i * 37) * 0.58;
    p.part('rock', x, 0.21, z, 0.32, 0.21 + (i % 4) * 0.044, 0.39, i % 2 ? 0x9d361a : 0xe86920);
  }
}

export const CARD_PITCH = 0.68;
export const FAN_OFFSET = 0.321;
export function cards(p: Sculpt) {
  p.box(0, -0.28, 0, 2.21, 0.48, 1.51, iron);
  for (let i = -1; i <= 1; i++) {
    const x = i * CARD_PITCH;
    p.box(x, 0, 0, 0.626, 0.116, 1.44, 0x00b64b);
    p.box(x, 0.066, 0, 0.597, 0.07, 1.33, 0x68ff37);
    p.box(x, 0.027, -0.71, 0.586, 0.23, 0.068, steel);
    p.box(x + 0.31, 0, 0, 0.037, 0.08, 0.89, gold);
    for (const s of sides) {
      p.box(x + s * 0.13, 0.149, -0.711, 0.146, 0.024, 0.05, rubber);
      p.part('tube', x, 0.11, s * FAN_OFFSET, 0.537, 0.054, 0.537, 0x062b28);
    }
  }
}

export function fan(p: Sculpt) {
  p.part('tube', 0, 0.177, 0, 0.141, 0.05, 0.141, 0xb7ff75);
  for (let i = 0; i < 5; i++) {
    const a = (2 * Math.PI * i) / 5;
    p.part(
      'box',
      0.14 * Math.sin(a),
      0.154,
      0.14 * Math.cos(a),
      0.083,
      0.036,
      0.186,
      0x5ba68a,
      0,
      a + 0.46,
    );
  }
}

// Both hydraulic links run from Z=0 to Z=1; the exposed ram survives loss of its armor.
export function ram(p: Sculpt) {
  p.part('tube', 0, 0, 0.5, 0.17, 1, 0.17, steel, axle);
  p.part('tube', 0, 0, 0.23, 0.265, 0.46, 0.265, iron, axle);
  p.part('tube', 0, 0, 0, 0.33, 0.49, 0.22, slate, 0, 0, axle);
}

export function boom(p: Sculpt) {
  p.box(0, 0, 0.51, 0.4, 0.33, 0.97, safety);
  p.box(0, 0.177, 0.38, 0.24, 0.06, 0.71, ochre);
  p.part('tube', 0, 0.241, 0.51, 0.11, 0.87, 0.11, steel, axle);
  p.part('tube', 0, 0.241, 0.29, 0.165, 0.45, 0.165, iron, axle);
  p.part('tube', 0, 0, 0, 0.5, 0.46, 0.27, safety, 0, 0, axle);
  p.part('tube', 0, 0, 0, 0.245, 0.54, 0.15, steel, 0, 0, axle);
  for (let i = 0; i < 3; i++) p.box(0, 0, 0.74 + i * 0.084, 0.407, 0.338, 0.044, iron);
}

export function claw(p: Sculpt) {
  p.part('tube', 0, 0.19, 0, 0.26, 0.34, 0.26, steel, 0, 0, axle);
  for (const s of sides) {
    p.part('box', s * 0.13, 0.048, 0, 0.095, 0.3, 0.19, iron, 0, 0, s * 0.32);
    p.box(s * 0.092, -0.107, 0, 0.144, 0.085, 0.16, steel);
  }
}

export function bucket(p: Sculpt) {
  p.part('box', 0.207, 0.081, 0, 0.147, 0.45, 0.45, safety, 0, 0, 0.23);
  p.part('box', 0.13, -0.14, 0, 0.36, 0.131, 0.45, ochre, 0, 0, -0.25);
  p.part('box', -0.194, 0.147, 0, 0.139, 0.36, 0.39, safety, 0, 0, -0.32);
  for (const z of [-0.17, 0, 0.17]) p.box(-0.097, -0.112, z, 0.237, 0.09, 0.087, steel);
}

export function sheath(p: Sculpt) {
  p.part('tube', 0, 0, 1.6, 0.35, 2.52, 0.35, 0x271531, axle);
  for (const z of [0.37, 0.73, 2.48, 2.8]) p.part('tube', 0, 0, z, 0.393, 0.104, 0.393, gold, axle);
  p.part('tube', 0, 0, 0.315, 0.28, 0.033, 0.28, rubber, axle);
  for (let i = 0; i < 4; i++) p.part('tube', 0, 0, 0.86 + i * 0.129, 0.37, 0.073, 0.37, lacquer, axle);
}

// The grip is the local origin. A gold tsuba and two-tone wrapped hilt remain outside the saya.
export function katana(p: Sculpt, second: boolean) {
  const line = second ? 0xff5d35 : 0x66ceff;
  p.part('tube', 0, 0, -0.112, 0.196, 0.95, 0.196, second ? wine : iron, axle);
  p.part('tube', 0, 0, -0.575, 0.223, 0.088, 0.223, gold, axle);
  for (let i = 0; i < 6; i++) p.part('tube', 0, 0, -0.46 + i * 0.13, 0.2, 0.042, 0.2, line, axle + 0.24);
  p.part('bevel', 0, 0, 0.29, 0.59, 0.111, 0.53, gold, axle);
  p.part('tube', 0, 0, 0.353, 0.264, 0.146, 0.264, ochre, axle);
  // A shallow bend toward the back edge, with a bright, tapered point.
  for (let i = 0; i < 3; i++) {
    const x = -0.012 * i * (i + 1);
    const z = 0.73 + i * 0.66;
    const a = -i * 0.054;
    p.part('box', x, 0, z, 0.215, 0.065, 0.679, iron, 0, a);
    p.part('box', x + 0.023, 0, z, 0.171, 0.085, 0.674, line, 0, a);
    p.part('box', x + 0.079, 0, z, 0.083, 0.105, 0.678, 0xf3ffff, 0, a);
  }
  p.part('ridge', -0.109, 0, 2.37, 0.214, 0.376, 0.09, 0xf3ffff, axle, 0, 0.153);
}
