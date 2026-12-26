import type { Berth } from './landing';
import type { District, DistrictMap } from './model';
import { palettes } from './view-architecture';
import { gold, ink, noise, type Sculpt, shade } from './view-craft';

// Both banks share the same tangent and origin. Positive v points into town.
export type LocalBox = (
  u: number,
  y: number,
  v: number,
  width: number,
  height: number,
  depth: number,
  color: number,
  turn?: number,
) => void;

export function localBox(p: Sculpt, x: number, z: number, yaw: number): LocalBox {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return (u, y, v, w, h, d, color, turn = 0) => {
    p.part('box', x + c * u + s * v, y, z - s * u + c * v, w, h, d, color, 0, yaw + turn);
  };
}

function berth(p: Sculpt, site: Berth, district: District) {
  const { lip, apron, yaw } = site;
  const box = localBox(p, lip.x, lip.z, yaw);
  const { shutter, sign, rim, trim } = palettes[district];
  const plank = district === 'canada' ? 0x99624c : shutter;
  if (district === 'canada') {
    for (const side of [-1, 1]) {
      const x = lip.x - site.outward.z * side * 2.19;
      const z = lip.z + site.outward.x * side * 2.19;
      p.part('tube', x, -0.15, z, 0.32, 0.46, 0.32, 0x99624c);
      p.part('tube', x, 0.085, z, 0.28, 0.025, 0.28, 0xe6b37d);
    }
  }
  const alternate = shade(plank, 1.23);
  const depth = Math.hypot(lip.x - apron.x, lip.z - apron.z) + 1.65;
  const boards = Math.ceil(depth / 0.32);
  const pitch = depth / boards;
  box(0, -0.238, depth / 2 - 0.1, 4.2, 0.496, depth + 0.2, rim);
  for (let i = 0; i < boards; i++) {
    box(0, 0.012, (i + 0.5) * pitch, 4.16, 0.004, pitch - 0.02, i % 2 ? alternate : plank);
  }
  box(0, 0.016, 0.06, 4.18, 0.004, 0.24, ink);
  for (let i = -5; i <= 5; i++) box(i * 0.38, 0.02, 0.06, 0.2, 0.004, 0.2, sign);
  for (const side of [-1, 1]) {
    box(side * 1.78, 0.017, depth / 2 + 0.1, 0.075, 0.005, depth - 0.24, trim);
    box(side * 2.08, 0.14, 0.34, 0.24, 0.31, 0.26, ink);
    box(side * 2.08, 0.32, 0.34, 0.29, 0.07, 0.29, sign);
    for (let i = 0; i < 3; i++) box(side * 1.22, 0.018, 1 + i * 0.92, 0.12, 0.006, 0.42, trim);
  }
}

function brokenSpan(box: LocalBox, district: District) {
  const { road, rim, trim, sign } = palettes[district];
  box(0, -0.32, -14.4, 5, 0.64, 13.2, road);
  for (let i = 0; i < 6; i++) box(0, 0.004, -11 - i * 1.8, 0.12, 0.008, 0.95, trim);
  for (const side of [-1, 1]) {
    box(side * 2.34, 0.006, -14.4, 0.09, 0.012, 13.2, trim);
    // Severed carriageway slabs and exposed girders jut out below street level.
    const stub = side === 1 ? 1.19 : 0.86;
    box(side * 1.12, -0.26, -0.36, 2.23, 0.48, stub, road);
    box(side * 1.12, -0.29, -7.64, 2.23, 0.52, 2 - stub, road);
    box(side * 1.8, -0.56, -0.61, 0.24, 0.21, 1.85, rim);
    box(side * 1.8, -0.56, -7.44, 0.24, 0.21, 1.74, rim);
    if (district !== 'europe') continue;
    box(side * 0.78, -0.04, -0.56, 0.1, 0.08, 1.4, trim);
    box(side * 0.78, 0.005, -14.1, 0.1, 0.01, 13.8, trim);
    box(side * 2.76, 1.3, -8.24, 0.12, 2.6, 0.12, rim);
    box(side * 2.76, 2.53, -7.7, 0.06, 0.06, 1.12, sign);
    box(side * 2.76, 1.65, -7.15, 0.045, 1.8, 0.045, ink);
  }
}

export function paintCanyonPads(p: Sculpt, { district, berths }: DistrictMap) {
  const { road, trim, rim } = palettes[district];
  for (const site of berths) {
    const { apron, lip, yaw } = site;
    const box = localBox(p, lip.x, lip.z, yaw);
    const center = Math.hypot(lip.x - apron.x, lip.z - apron.z);
    const depth = center + 1.65;
    brokenSpan(box, district);
    box(0, -0.15, depth / 2, 4.4, 0.324, depth, road);
    box(0, 0.014, 0.28, 4.4, 0.004, 0.52, rim);
    for (let i = -5; i <= 5; i++) box(i * 0.38, 0.018, 0.28, 0.18, 0.004, 0.5, gold, 0.42);
    for (const side of [-1, 1]) {
      box(side * 2, 0.017, depth / 2 + 0.28, 0.1, 0.01, depth - 0.56, trim);
      for (const v of [center - 0.4, center + 0.4]) {
        box(side * 0.59, 0.017, v, 1.34, 0.01, 0.16, trim, side * 0.47);
      }
    }
  }
}

function freightCanal(p: Sculpt) {
  for (const [left, right] of [
    [-15, -12],
    [-8, -2],
    [2, 9],
  ]) {
    const x = (left + right) / 2;
    p.box(x, -0.018, -15.5, right - left, 0.06, 3, 0x353a70);
    for (let i = left; i < right; i++) {
      for (let j = 0; j < 3; j++)
        p.box(
          i + 0.5,
          0.017,
          -16.5 + j + noise(i, j, 7) * 0.5,
          0.25 + noise(i, j, 11) * 0.61,
          0.004,
          0.05,
          j === 0 ? 0x23254d : 0x879bd4,
        );
      for (const z of [-16.95, -14.05]) {
        p.box(i + 0.5, 0.055, z, 0.98, 0.11, 0.14, 0x52647a);
        p.box(i + 0.5, 0.12, z, 0.23, 0.02, 0.15, i % 2 ? ink : 0xbfdf58);
      }
    }
  }
  for (const x of [-10, 0]) {
    p.box(x, 0.005, -15.5, 4, 0.02, 3.4, 0x52647a);
    for (let i = 0; i < 10; i++) p.box(x, 0.018, -16.94 + i * 0.32, 3.77, 0.005, 0.04, 0x819293);
    for (const side of [-1, 1]) {
      p.box(x + side * 1.92, 0.28, -15.5, 0.08, 0.08, 3.2, 0x944c87);
      for (const z of [-17, -15.5, -14]) {
        p.box(x + side * 1.92, 0.15, z, 0.14, 0.32, 0.14, ink);
        p.box(x + side * 1.92, 0.36, z, 0.16, 0.08, 0.16, 0xbfdf58);
      }
    }
  }
}

function timberMill(p: Sculpt) {
  for (const z of [12.5, 18.5]) {
    for (let i = 0; i < 5; i++) {
      const row = i >= 3;
      const dz = (row ? i - 3.5 : i - 1) * 0.31;
      const y = row ? 0.436 : 0.166;
      p.part('tube', 11, y, z + dz, 0.31, 3.86, 0.31, 0x885643, 0, 0, Math.PI / 2);
      for (const side of [-1, 1])
        p.part('tube', 11 + side * 1.933, y, z + dz, 0.23, 0.018, 0.23, 0xe6b37d, 0, 0, Math.PI / 2);
    }
    for (const x of [9.58, 12.42]) p.box(x, 0.298, z, 0.09, 0.6, 0.95, ink);
    for (const dz of [-0.16, 0.16]) p.box(11, 0.59, z + dz, 3.8, 0.055, 0.15, 0xdef2ff);
    for (const x of [6, 7, 8, 14, 15, 16]) p.box(x, 0.016, z, 0.56, 0.01, 0.11, 0xeb493e);
  }
  for (let i = 0; i < 8; i++) {
    p.part('box', 6.15 + i * 1.33, 0.012, 13.3 + i * 0.62, 0.89, 0.009, 0.092, 0xeb493e, 0, -0.436);
  }
}

export function paintWharves(p: Sculpt, { district, berths }: DistrictMap) {
  for (const site of berths) berth(p, site, district);
}

export function paintLandmarks(p: Sculpt, { district }: DistrictMap) {
  if (district === 'europe') freightCanal(p);
  if (district === 'canada') timberMill(p);
}
