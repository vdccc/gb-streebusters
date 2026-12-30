import * as T from 'three';
import { districtRadius, rimRadius } from './island';
import type { District } from './model';
import { palettes } from './view-architecture';
import { bands } from './view-coast';
import { noise, sculpt, shade, type Sculpt } from './view-craft';
import { localBox, type LocalBox } from './view-wharves';

const cutMaterial = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });

/** A single section, swept from the central street down the fault and up the opposite bank. */
function fault(district: District) {
  const { stone, road, rim, abyss } = palettes[district];
  const rock = {
    croatia: 0xa2c3c4,
    europe: 0x564878,
    canada: 0x9acdee,
    lockworks: 0x688f89,
    exchange: 0x875b51,
    spillway: 0x6495a8,
  }[district];
  const seam = shade(rock, 0.44);
  return bands(
    [
      [-districtRadius(district) - 1, -0.07, rim],
      [-4.42, -0.055, stone],
      [-4.3, 0.006, stone],
      [-4.16, 0.007, road],
      [-1.4, 0.007, road],
      [-1.28, 0.008, stone],
      [0.55, 0.008, stone],
      [0.55, -0.32, rim],
      [0.22, -0.38, seam],
      [0.22, -1.78, rock],
      [0.44, -1.9, seam],
      [0.44, -3.1, seam],
      [0.25, -3.28, rock],
      [0.25, -6.6, abyss],
      [0.65, -10.5, abyss],
      [7.6, -10.5, abyss],
      [7.94, -6.6, abyss],
      [7.94, -3.28, rock],
      [7.68, -3.1, seam],
      [7.68, -1.9, seam],
      [7.92, -1.78, rock],
      [7.92, -0.38, stone],
      [7.65, -0.32, rim],
      [7.65, -0.04, stone],
      [10, -0.04, rim],
      [24, -0.04, abyss],
      [260, -0.04, abyss],
    ],
    cutMaterial,
    district,
  );
}

function arcade(box: LocalBox) {
  // Mismatched stumps of the aqueduct. Keep the break visible between the two spans.
  for (const side of [-1, 1]) {
    const u = side * 1.14;
    box(u, -3.25, -6.48, 0.54, 6, 1.24, 0x90b4b9);
    box(u, -1.24, -6.48, 0.91, 0.6, 1.36, 0xb9d7d4);
    box(u, -0.83, -6.48, 1.48, 0.4, 1.38, 0xcbdede);
    box(u, -0.37, -6.82, 2.26, 0.54, 2.3, 0xcbdede);
    box(u, -0.31, -0.68, 2.26, 0.55, side > 0 ? 1.8 : 2.7, 0xb9d7d4);
  }
  box(0, -0.08, -6.83, 4.65, 0.11, 1.56, 0x0baca4);
}

function platform(box: LocalBox) {
  box(0, 0.04, -8.67, 9.6, 0.22, 2.15, 0x52647a);
  box(0, 0.16, -7.76, 9.6, 0.04, 0.16, 0xbfdf58);
  for (const u of [-4, 0, 4]) box(u, 1, -9, 0.2, 1.84, 0.2, 0x393664);
  box(0, 1.93, -8.51, 9.7, 0.22, 2.49, 0x944c87);
  box(0, 1.87, -7.25, 9.7, 0.09, 0.05, 0xe7fcc4);
  box(-2.2, 1.48, -7.75, 2.44, 0.68, 0.15, 0x393664);
  box(-2.2, 1.48, -7.65, 1.9, 0.23, 0.07, 0xbfdf58);
}

function crane(box: LocalBox) {
  box(0, 3.78, -15.2, 0.91, 7.7, 0.92, 0xeb493e);
  box(0, 7.16, -15.2, 1.6, 1.14, 1.65, 0x15665e);
  box(1.7, 7.96, -15.2, 9.5, 0.49, 0.74, 0xeb493e);
  box(-2.6, 7.38, -15.2, 1.3, 1.1, 1.22, 0x52647a);
  box(5.2, 6.23, -15.2, 0.08, 3.4, 0.08, 0x213f56);
  box(5.2, 4.56, -15.2, 0.55, 0.51, 0.55, 0xeb493e);
}

function city(p: Sculpt, district: District) {
  const { plaster, rim, shutter, glass, reflection, roofs } = palettes[district];
  const snow = district === 'canada';
  const step = (Math.PI / 4 - 0.27) / 5;
  for (let sector = 0; sector < 8; sector++) {
    const mid = (sector + 0.5) * (Math.PI / 4);
    const r = rimRadius(mid, district);
    const block = localBox(p, r * Math.cos(mid), r * Math.sin(mid), -mid - Math.PI / 2);
    if (district === 'croatia') arcade(block);
    else if (snow) crane(block);
    else platform(block);

    // Reserve the first and last 0.135 radians of every octant for the approach road.
    for (let j = -2; j <= 2; j++) {
      const a = mid + j * step;
      const radius = rimRadius(a, district) + 12.35;
      const yaw = -a - Math.PI / 2;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      const box = localBox(p, x, z, yaw);
      const w = radius * step;
      const i = sector * 5 + j + 2;
      const height = 1.7 + Math.floor(noise(i, 7) * 3) * 0.83;
      const back = 4.8 + noise(i, 18) * 5;
      const wall = plaster[i % plaster.length];
      const roof = snow ? 0xdef2ff : roofs[i % roofs.length];
      box(0, back / 2 - 0.1, -7.5, w * 1.22, back, 5, i % 2 ? rim : shutter);
      box(0, back, -7.5, w * 1.24, 0.23, 5.2, roof);
      box(0, height / 2 - 0.1, 0, w, height, 4.3, wall);
      if (district === 'europe') box(0, height, 0, w, 0.25, 4.43, roof);
      else p.part('ridge', x, height - 0.11, z, w * 1.02, 0.91, 4.6, roof, 0, yaw);

      for (let y = 0.57; y < height - 0.3; y += 0.83) {
        const pane = i % 3 ? glass : reflection;
        box(0, y, 2.16, w * 0.72, 0.41, 0.06, pane);
        if (district === 'croatia') box(0, y - 0.19, 2.4, w * 0.82, 0.24, 0.58, shutter);
      }
    }
  }
}

function utilities(p: Sculpt, district: District) {
  const { rim, sign, stone } = palettes[district];
  for (let i = 0; i < 32; i++) {
    const a = ((i + 0.5) * Math.PI) / 16;
    const r = rimRadius(a, district) + (i % 2 ? 0.56 : 7.58);
    const x = r * Math.cos(a);
    const z = r * Math.sin(a);
    const size = 2.8 + 3.2 * noise(i, 4);
    p.part('tube', x, -size / 2 - 0.32, z, 0.4, size, 0.4, rim);
    for (const y of [-0.56, -size]) p.part('tube', x, y, z, 0.55, 0.22, 0.55, sign);
    p.part('rock', x, -4.8, z, 1.8, 3.5, 1.25, stone, 0, -a - Math.PI / 2);
  }
}

export class Canyon {
  readonly group = new T.Group();
  private readonly cut;
  private readonly skyline;
  private readonly pipes;

  constructor(district: District) {
    this.cut = fault(district);
    this.skyline = sculpt((paint) => city(paint, district));
    this.pipes = sculpt((paint) => utilities(paint, district));
    this.group.add(this.cut, this.skyline, this.pipes);
  }

  update(_time: number, _reduced: boolean, effects = 1) {
    this.pipes.visible = effects >= 0.5;
  }

  dispose() {
    this.cut.geometry.dispose();
    this.skyline.geometry.dispose();
    this.pipes.geometry.dispose();
  }
}
