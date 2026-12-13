import { districtRadius } from './island';
import { QUAYS, type Quay } from './landing';
import type { District } from './model';
import { gold, ink, noise, paper, rust, type Sculpt } from './view-craft';

// Local coordinates: u across the ramp, v inwards from the waterline.
// Deck, paint and bollards are baked into the existing scenery batch.
function berth(p: Sculpt, radius: number, quay: Quay) {
  const side = quay === 'west' ? -1 : 1;
  function box(u: number, y: number, v: number, w: number, h: number, d: number, color: number) {
    if (quay !== 'south') p.box(side * (radius - v), y, u - 0.5, d, h, w, color);
    else p.box(u + 0.5, y, radius - v, w, h, d, color);
  }
  box(0, -0.238, 2.2, 4.2, 0.496, 4.6, 0x40525a);
  for (let i = 0; i < 14; i++) {
    box(0, 0.012, 0.07 + i * 0.32, 4.16, 0.004, 0.3, i % 2 ? 0x87938c : 0x7d8b89);
  }
  box(0, 0.016, 0.06, 4.18, 0.004, 0.24, ink);
  for (let i = -5; i <= 5; i++) box(i * 0.38, 0.02, 0.06, 0.2, 0.004, 0.2, gold);
  for (const side of [-1, 1]) {
    box(side * 1.78, 0.017, 2.34, 0.075, 0.005, 4.2, paper);
    for (const v of [0.34, 3.8]) {
      box(side * 2.08, 0.14, v, 0.24, 0.31, 0.26, ink);
      box(side * 2.08, 0.32, v, 0.29, 0.07, 0.29, gold);
    }
    for (let i = 0; i < 3; i++) box(side * 1.22, 0.018, 1 + i * 0.92, 0.12, 0.006, 0.42, paper);
  }
}

function freightCanal(p: Sculpt) {
  for (const [left, right] of [
    [-15, -12],
    [-8, -2],
    [2, 9],
  ]) {
    const x = (left + right) / 2;
    p.box(x, -0.018, -15.5, right - left, 0.06, 3, 0x326875);
    for (let i = left; i < right; i++) {
      for (let j = 0; j < 3; j++)
        p.box(
          i + 0.5,
          0.017,
          -16.5 + j + noise(i, j, 7) * 0.5,
          0.25 + noise(i, j, 11) * 0.61,
          0.004,
          0.05,
          j === 0 ? 0x244755 : 0x61a4ab,
        );
      for (const z of [-16.95, -14.05]) {
        p.box(i + 0.5, 0.055, z, 0.98, 0.11, 0.14, 0x74746b);
        p.box(i + 0.5, 0.12, z, 0.23, 0.02, 0.15, i % 2 ? paper : gold);
      }
    }
  }
  for (const x of [-10, 0]) {
    p.box(x, 0.005, -15.5, 4, 0.02, 3.4, 0x535f64);
    for (let i = 0; i < 10; i++) p.box(x, 0.018, -16.94 + i * 0.32, 3.77, 0.005, 0.04, 0x819293);
    for (const side of [-1, 1]) {
      p.box(x + side * 1.92, 0.28, -15.5, 0.08, 0.08, 3.2, rust);
      for (const z of [-17, -15.5, -14]) {
        p.box(x + side * 1.92, 0.15, z, 0.14, 0.32, 0.14, ink);
        p.box(x + side * 1.92, 0.36, z, 0.16, 0.08, 0.16, gold);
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
    for (const dz of [-0.16, 0.16]) p.box(11, 0.59, z + dz, 3.8, 0.055, 0.15, 0xdbe6e7);
    for (const x of [6, 7, 8, 14, 15, 16]) p.box(x, 0.016, z, 0.56, 0.01, 0.11, rust);
  }
  for (let i = 0; i < 8; i++) {
    p.part('box', 6.15 + i * 1.33, 0.012, 13.3 + i * 0.62, 0.89, 0.009, 0.092, 0xc58237, 0, -0.436);
  }
}

export function paintWharves(p: Sculpt, district: District) {
  const radius = districtRadius(district);
  for (const quay of QUAYS) berth(p, radius, quay);
  if (district === 'europe') freightCanal(p);
  if (district === 'canada') timberMill(p);
}
