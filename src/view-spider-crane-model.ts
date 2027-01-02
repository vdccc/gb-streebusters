import { gold, ink, type Sculpt } from './view-craft';

const iron = 0x18202d;
const rubber = 0x101421;
const slate = 0x394659;
const steel = 0x8798ab;
const ivory = 0xfff1ca;
const safety = 0xffb21c;
const ochre = 0xbd5813;
const hazard = 0xff594a;
const rust = 0xa94538;
const glass = 0x1d4c63;
const sides = [-1, 1];

// Unit truss along +Z. The view stretches it between leg joints.
export function leg(p: Sculpt) {
  p.box(0, 0, 0.5, 0.4, 0.28, 1, iron);
  p.box(0, 0.15, 0.5, 0.18, 0.11, 0.9, safety);
  p.box(0, -0.02, 0.2, 0.46, 0.36, 0.2, slate);
  p.box(0, -0.02, 0.8, 0.3, 0.24, 0.13, steel);
  for (let i = 0; i < 4; i++) p.part('tube', 0, 0.02, 0.18 + i * 0.21, 0.2, 0.06, 0.2, steel);
}

export function joint(p: Sculpt) {
  p.part('tube', 0, 0, 0, 0.62, 0.36, 0.62, ochre, Math.PI / 2);
  p.part('tube', 0, 0, 0, 0.42, 0.5, 0.42, steel, Math.PI / 2);
  p.part('tube', 0, 0, 0, 0.18, 0.62, 0.18, iron, Math.PI / 2);
}

export function foot(p: Sculpt) {
  p.part('bevel', 0, 0.16, 0, 0.72, 0.32, 0.72, iron);
  p.part('tube', 0, 0.34, 0, 0.46, 0.22, 0.46, steel);
  p.part('bevel', 0, 0.04, 0, 0.84, 0.1, 0.84, rubber);
  p.part('tube', 0, 0.07, 0, 0.5, 0.08, 0.5, safety);
}

export function pedestal(p: Sculpt) {
  p.box(0, 0.24, 0, 1.42, 0.48, 1.42, ink);
  p.part('bevel', 0, 0.16, 0, 1.5, 0.32, 1.5, rubber);
  p.part('bevel', 0, 0.58, 0, 1.24, 0.22, 1.24, slate);
  p.box(0, 0.74, 0, 1.04, 0.2, 1.04, ochre);
  p.part('tube', 0, 0.88, 0, 0.94, 0.12, 0.94, steel);
  for (const side of sides) {
    for (const end of sides) {
      p.box(side * 0.45, 0.62, end * 0.45, 0.34, 0.08, 0.12, safety);
      p.part('tube', side * 0.61, 0.32, end * 0.61, 0.18, 0.22, 0.18, steel);
    }
  }
}

export function tower(p: Sculpt) {
  p.box(0, 1.78, 0, 0.62, 1.74, 0.62, slate);
  for (const side of sides) {
    for (const end of sides) {
      p.box(side * 0.35, 1.8, end * 0.35, 0.16, 1.86, 0.16, ochre);
      p.box(side * 0.35, 1.78, end * 0.35, 0.08, 1.86, 0.2, safety);
    }
  }
  for (const y of [1.12, 1.72, 2.32, 2.64]) {
    p.box(0, y, 0, 0.86, 0.12, 0.86, safety);
    p.box(0, y + 0.01, 0.44, 0.5, 0.08, 0.06, iron);
    p.box(0, y + 0.01, -0.44, 0.5, 0.08, 0.06, iron);
  }
  for (const x of [-0.48, 0.48]) {
    p.part('tube', x, 1.84, 0, 0.09, 1.62, 0.09, steel);
    p.part('tube', x, 1.05, 0, 0.12, 0.22, 0.12, iron);
  }
  for (let i = 0; i < 5; i++) p.box(0.38, 1.24 + i * 0.31, 0.47, 0.26, 0.05, 0.06, ivory);
  p.box(0, 2.66, 0, 0.96, 0.14, 0.96, iron);
}

export function slewing(p: Sculpt) {
  p.part('tube', 0, 0.1, 0, 1.14, 0.2, 1.14, steel);
  p.part('tube', 0, 0.22, 0, 0.88, 0.12, 0.88, iron);
  // Operator cab sits behind the boom pivot so the street camera sees its glass.
  p.box(0, 0.62, -0.3, 1.02, 0.76, 0.82, ochre);
  p.box(0, 1.03, -0.3, 1.14, 0.12, 0.94, safety);
  p.box(0, 0.72, -0.73, 0.72, 0.42, 0.06, glass);
  p.box(0, 0.72, -0.77, 0.56, 0.26, 0.03, 0x2d6a86);
  for (const side of sides) {
    p.box(side * 0.53, 0.72, -0.3, 0.06, 0.42, 0.6, glass);
    p.box(side * 0.56, 0.72, -0.3, 0.03, 0.28, 0.42, 0x2d6a86);
    p.box(side * 0.36, 0.46, 0.22, 0.14, 0.62, 0.34, ochre);
    p.part('tube', side * 0.36, 0.58, 0.14, 0.18, 0.06, 0.18, steel, Math.PI / 2);
  }
  p.box(0, 0.38, -0.9, 0.84, 0.42, 0.28, ink);
  for (const side of sides) p.box(side * 0.3, 0.38, -1.03, 0.14, 0.3, 0.06, safety);
  p.part('tube', 0, 0.58, -0.5, 0.42, 0.82, 0.42, steel, 0, 0, Math.PI / 2);
  p.part('tube', 0, 0.58, -0.5, 0.24, 0.88, 0.24, iron, 0, 0, Math.PI / 2);
  p.part('tube', 0, 1.09, -0.3, 0.18, 0.18, 0.18, hazard);
}

// Unit boom along +Z from the slew pivot. View scales z to its working length.
export function boom(p: Sculpt) {
  p.box(0, 0, 0.5, 0.38, 0.32, 1, safety);
  p.box(0, 0.19, 0.5, 0.17, 0.09, 0.94, ochre);
  p.box(0, -0.18, 0.5, 0.12, 0.07, 0.9, iron);
  for (let i = 0; i < 8; i++) {
    const z = 0.08 + i * 0.12;
    p.box(0, 0, z, 0.4, 0.34, 0.034, iron);
    p.box(0, 0.12, z + 0.06, 0.28, 0.08, 0.07, slate);
    p.box(0, -0.11, z + 0.06, 0.2, 0.06, 0.05, steel);
  }
  for (const side of sides) {
    p.part('tube', side * 0.14, 0.24, 0.56, 0.05, 0.7, 0.05, steel);
    p.part('tube', side * 0.16, 0.02, 0.54, 0.06, 0.78, 0.06, slate);
  }
  p.part('tube', 0, 0, 1, 0.36, 0.24, 0.36, steel, 0, 0, Math.PI / 2);
  p.part('tube', 0, 0, 1.03, 0.24, 0.32, 0.24, iron, 0, 0, Math.PI / 2);
}

export function counterJib(p: Sculpt) {
  p.box(0, 0, -0.5, 0.36, 0.26, 1, safety);
  p.box(0, 0.13, -0.5, 0.16, 0.08, 0.92, ochre);
  for (let i = 0; i < 4; i++) p.box(0, 0, -0.16 - i * 0.2, 0.38, 0.28, 0.035, iron);
  p.box(0, -0.27, -0.82, 0.72, 0.42, 0.36, ink);
  for (const side of sides) p.box(side * 0.27, -0.27, -1.02, 0.12, 0.34, 0.08, safety);
}

// Hanging block; its origin is the cable attachment at the boom tip.
export function cargo(p: Sculpt) {
  for (const side of sides) {
    p.part('tube', side * 0.2, -0.34, 0, 0.055, 0.68, 0.055, steel);
    p.part('tube', side * 0.2, -0.1, 0, 0.09, 0.1, 0.09, iron);
  }
  p.part('tube', 0, -0.68, 0, 0.24, 0.14, 0.24, steel, Math.PI / 2);
  p.part('tube', 0, -0.76, 0, 0.16, 0.12, 0.16, iron);
  p.box(0, -1.16, 0, 0.86, 0.78, 0.86, slate);
  p.box(0, -0.77, 0, 0.94, 0.1, 0.94, iron);
  p.box(0, -1.55, 0, 0.94, 0.1, 0.94, iron);
  for (const side of sides) {
    p.box(side * 0.44, -1.16, 0, 0.08, 0.5, 0.52, rust);
    p.box(0, -1.16, side * 0.44, 0.52, 0.5, 0.08, rust);
    p.box(side * 0.27, -1.16, 0.44, 0.14, 0.44, 0.04, safety);
    p.box(side * 0.27, -1.16, -0.44, 0.14, 0.44, 0.04, safety);
    p.box(side * 0.15, -1.16, 0.45, 0.16, 0.16, 0.05, iron);
    p.part('tube', side * 0.28, -0.66, 0, 0.14, 0.1, 0.14, steel);
  }
  p.box(0, -1.16, 0.45, 0.2, 0.22, 0.07, gold);
  p.part('tube', 0, -0.78, 0, 0.36, 0.05, 0.36, steel, Math.PI / 2);
}

// A cardinal equipment pod with a shutter; the view clones its material for hit feedback.
export function pod(p: Sculpt) {
  p.box(0, 0.42, 0, 0.5, 0.84, 0.5, ink);
  p.part('bevel', 0, 0.08, 0, 0.62, 0.16, 0.62, rubber);
  p.box(0, 0.9, 0, 0.72, 0.62, 0.64, slate);
  p.box(0, 1.16, 0, 0.78, 0.12, 0.7, safety);
  p.box(0, 0.9, 0.34, 0.58, 0.46, 0.12, iron);
  for (let i = -1; i <= 1; i++) p.box(0, 0.9 + i * 0.12, 0.41, 0.48, 0.06, 0.045, ochre);
  p.box(0, 0.58, 0, 0.8, 0.08, 0.72, hazard);
  for (const side of sides) p.box(side * 0.34, 0.9, -0.18, 0.08, 0.5, 0.26, iron);
}

// Emissive lamp sitting above a pod.
export function beacon(p: Sculpt) {
  p.part('tube', 0, 0, 0, 0.18, 0.14, 0.18, steel);
  p.part('tube', 0, 0.14, 0, 0.14, 0.2, 0.14, ivory);
  p.part('tube', 0, 0.26, 0, 0.2, 0.08, 0.2, iron);
}

export function beaconDome(p: Sculpt) {
  p.part('ball', 0, 0.22, 0, 0.3, 0.28, 0.3, hazard);
}
