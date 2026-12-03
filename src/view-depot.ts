import * as T from 'three';
import { DEPOT_GATE } from './depot';
import { noise, sculpt, shade } from './view-craft';

export function makeDepotScenery() {
  const scenery = sculpt((p) => {
    const stone = 0x9a8b7b;
    const masonry = (x: number, z: number, length: number, upright = false) => {
      for (let row = 0; row < 3; row++) {
        const count = Math.ceil(length / 0.54);
        const unit = length / count;
        for (let i = 0; i < count; i++) {
          const offset = (i + 0.5) * unit - length * 0.5;
          const tint = shade(stone, 0.75 + noise(x + i, z, row + 12) * 0.38 + row * 0.08);
          p.box(
            x + (upright ? 0 : offset),
            0.14 + row * 0.24,
            z + (upright ? offset : 0),
            upright ? 0.32 : unit - 0.025,
            0.23,
            upright ? unit - 0.025 : 0.32,
            tint,
          );
        }
      }
      p.box(x, 0.76, z, upright ? 0.45 : length, 0.11, upright ? length : 0.45, 0xb5aa94);
    };
    masonry(-5.03, 9.62, 6.4, true);
    masonry(4.0, 9.62, 6.4, true);
    masonry(-0.49, 12.82, 9);
    masonry(-2.87, DEPOT_GATE.z, 4.25);
    masonry(2.84, DEPOT_GATE.z, 2.28);

    const wx = -2.95,
      wz = 8.25;
    p.box(wx, 0.07, wz, 3.92, 0.14, 2.94, 0x71655b);
    p.box(wx, 1.22, wz - 1.35, 3.95, 2.45, 0.26, 0xb0a08a);
    for (const x of [wx - 1.83, wx + 1.83]) {
      p.box(x, 1.24, wz, 0.28, 2.48, 2.76, 0xb8a88d);
      for (let i = 0; i < 10; i++)
        p.box(
          x + (x < wx ? -0.145 : 0.145),
          0.36 + (i % 5) * 0.34,
          wz - 1.13 + Math.floor(i / 5) * 1.7 + (i % 2) * 0.22,
          0.025,
          0.14,
          0.31,
          shade(0x9e8f7e, 0.83 + noise(i, x, 20) * 0.31),
        );
    }
    p.box(wx, 2.24, wz + 1.32, 3.95, 0.39, 0.26, 0x9e927f);
    p.box(wx, 2.06, wz + 1.5, 3.93, 0.15, 0.18, 0x5b4839);
    for (const side of [-1, 1]) {
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 15; col++) {
          p.part(
            'box',
            wx - 2.02 + col * 0.283,
            2.61 + row * 0.1,
            wz + side * (1.36 - row * 0.29),
            0.28,
            0.11,
            0.32,
            shade(0x964f3a, 0.68 + noise(col, row, side + 5) * 0.63),
            -side * 0.31,
          );
        }
      }
    }
    p.box(wx, 3.12, wz, 4.23, 0.13, 0.21, 0xa6644b);
    p.box(wx, 1.87, wz + 1.52, 0.53, 0.17, 0.53, 0x48362d);
    p.box(wx, 1.755, wz + 1.54, 0.28, 0.085, 0.25, 0xffc971);
    for (const [x, z] of [
      [-4.13, 8.1],
      [-1.62, 7.5],
      [-2.05, 8.0],
      [-4.3, 10.55],
    ]) {
      p.box(x, 0.27, z, 0.53, 0.54, 0.54, 0x805d3c);
      p.box(x, 0.29, z + 0.278, 0.46, 0.085, 0.026, 0xb99a63);
    }

    for (const x of [-0.75, 1.7]) {
      p.box(x, 0.86, DEPOT_GATE.z, 0.43, 1.72, 0.48, stone);
      p.box(x, 1.73, DEPOT_GATE.z, 0.49, 0.13, 0.56, 0xb9a588);
    }

    for (let i = 0; i < 67; i++) {
      const x = -4.7 + noise(i, 6, 11) * 8.4;
      const z = 6.9 + noise(i, 4, 17) * 5.6;
      p.box(
        x,
        0.018,
        z,
        0.12 + noise(i, 0, 7) * 0.31,
        0.008,
        0.028,
        shade(0x997e62, 0.55 + noise(i, x, 2) * 0.65),
      );
    }
  });
  const lamp = new T.PointLight(0xff9a47, 21, 7.4, 1.8);
  lamp.position.set(-2.95, 1.8, 10.1);
  const gateLamp = new T.PointLight(0xffad5f, 9, 4.5, 1.8);
  gateLamp.position.set(1.7, 2.0, DEPOT_GATE.z + 0.28);
  const group = new T.Group();
  const leaves = [-1, 1].map((side) => {
    const leaf = sculpt((p) => {
      for (let i = 0; i < 8; i++) {
        const x = side * (0.08 + i * 0.14);
        p.box(x, 0.65, 0, 0.048, 1.21, 0.052, shade(0x584640, 0.79 + noise(i, side, 1)));
        p.part('rock', x, 1.29, 0, 0.09, 0.11, 0.09, 0x866c54);
      }
      for (const y of [0.26, 0.94]) p.box(side * 0.55, y, 0, 1.1, 0.046, 0.05, 0x4c3f3a);
    });
    leaf.position.set(side < 0 ? 1.63 : -0.69, 0, DEPOT_GATE.z);
    group.add(leaf);
    return leaf;
  });
  group.add(scenery, lamp, gateLamp);
  group.visible = false;
  return {
    group,
    onceOpen(amount: number) {
      for (let i = 0; i < leaves.length; i++) leaves[i].rotation.y = amount * (i === 0 ? -1.35 : 1.35);
    },
  };
}
