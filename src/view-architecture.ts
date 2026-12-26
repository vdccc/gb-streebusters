import type { Building, District, Point } from './model';
import { blue, gold, ink, noise, paper, rust, Sculpt, shade, water } from './view-craft';

export const palettes = {
  croatia: {
    backdrop: 0x164872,
    abyss: 0x173452,
    bounce: 0x74e9df,
    rim: 0x659eac,
    stone: 0xcbdede,
    road: 0x526878,
    lane: 0xbedadf,
    green: 0x65b39c,
    foliage: [0x16695e, 0x228776, 0x41a681],
    plaster: [0xcbdede, 0x8ecbc9, 0x5daebd, 0xe9f3ef],
    roofs: [0xed6255, 0xd95350, 0xfa7863],
    trim: 0xedf8f6,
    shutter: 0x2053ae,
    glass: 0x164872,
    reflection: 0x81d8ed,
    sign: 0x43e1d4,
    vehicle: 0x0baca4,
  },
  europe: {
    backdrop: 0x303365,
    abyss: 0x211a43,
    bounce: 0xb8a2fb,
    rim: 0x646892,
    stone: 0x989eb8,
    road: 0x494e68,
    lane: 0xb5b8d5,
    green: 0x668786,
    foliage: [0x264f5b, 0x47726b, 0x699078],
    plaster: [0x944c87, 0xad6588, 0x726294, 0xa39cbf],
    roofs: [0x393664, 0x52647a, 0x56487b],
    trim: 0xd3daee,
    shutter: 0x393664,
    glass: 0x252948,
    reflection: 0x99a9ea,
    sign: 0xbfdf58,
    vehicle: 0x944c87,
  },
  canada: {
    backdrop: 0x163c55,
    abyss: 0x213f56,
    bounce: 0x9acdee,
    rim: 0x9acdee,
    stone: 0xabc8df,
    road: 0x4d6379,
    lane: 0xe2eefb,
    green: 0xdef2ff,
    foliage: [0x0e4848, 0x15665e, 0x278273],
    plaster: [0xeb493e, 0x53959b, 0x9acdee, 0x347372],
    roofs: [0x15665e, 0x376680, 0xa4383d],
    trim: 0xdef2ff,
    shutter: 0x15665e,
    glass: 0x244961,
    reflection: 0x9acdee,
    sign: 0xff8776,
    vehicle: 0xeb493e,
  },
};

type Palette = (typeof palettes)[District];
const timber = 0x554751;

function window(
  paint: Sculpt,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  palette: Palette,
  shutters = false,
) {
  const { trim, shutter, glass, reflection } = palette;
  paint.box(x, y, z, w + 0.09, h + 0.09, 0.044, trim);
  // Keep the same lit rooms across terrain rebuilds.
  const lit = noise(x, y, z * 101) > 0.71;
  paint.box(x, y, z + 0.03, w, h, 0.023, lit ? reflection : glass);
  paint.box(x, y + h * 0.25, z + 0.043, w * 0.95, h * 0.24, 0.004, lit ? trim : reflection);
  paint.box(x, y, z + 0.046, 0.025, h, 0.012, shade(trim, 0.8));
  paint.box(x, y + h * 0.11, z + 0.047, w, 0.025, 0.014, shade(trim, 0.8));
  paint.box(x, y - h / 2 - 0.032, z + 0.055, w + 0.14, 0.065, 0.097, trim);
  if (!shutters) return;

  const side = w * 0.68;
  for (const sign of [-1, 1]) {
    const offset = x + side * sign;
    paint.box(offset, y, z + 0.032, w * 0.29, h * 1.04, 0.035, shutter);
    paint.box(offset, y - 0.085, z + 0.052, w * 0.24, 0.025, 0.018, shade(shutter, 0.8));
  }
}

function brickwork(paint: Sculpt, lot: Building, z: number, upper: number, color: number) {
  for (let row = 1; row <= Math.floor(upper * 5); row++) {
    const y = row * 0.2;
    paint.box(lot.x, y, z, lot.w, 0.013, 0.015, shade(color, 0.83));
    for (let offset = -0.5 + (row % 2) * 0.12; offset < 0.48; offset += 0.22) {
      paint.box(lot.x + offset * lot.w, y + 0.086, z, 0.014, 0.18, 0.016, shade(color, 0.87));
    }
  }
}

function pitchedRoof(paint: Sculpt, lot: Building, y: number, rise: number, red: number) {
  const { x, z, w, d } = lot;
  const roofW = w + 0.22;
  const roofD = d + 0.25;
  const length = Math.hypot(roofW / 2, rise);
  const pitch = Math.atan2(rise, roofW / 2);
  paint.part('ridge', x, y, z, roofW, rise, roofD, red);
  paint.box(x, y, z, roofW + 0.035, 0.08, roofD + 0.035, shade(red, 0.64));
  paint.box(x, y + rise, z, 0.11, 0.073, roofD + 0.045, shade(red, 1.12));
  const seams = Math.max(4, Math.ceil(roofD * 5));
  for (let row = 0; row < seams; row++) {
    const v = z + (row / (seams - 1) - 0.5) * (roofD - 0.05);
    const color = shade(red, 0.87 + noise(x, v, row) * 0.28);
    for (const side of [-1, 1]) {
      paint.part(
        'box',
        x + (roofW / 4) * side,
        y + rise / 2 + 0.025,
        v,
        length,
        0.045,
        0.048,
        color,
        0,
        0,
        -side * pitch,
      );
    }
  }
}

/** A leaded skylight lies on the actual right-hand roof plane, not a billboard. */
function rooflight(paint: Sculpt, lot: Building, y: number, rise: number, palette: Palette) {
  const pitch = Math.atan2(rise, (lot.w + 0.22) / 2);
  const x = lot.x + lot.w * 0.23;
  const z = lot.z - lot.d * 0.1;
  const level = y + rise - Math.tan(pitch) * (x - lot.x);
  const span = Math.min(1.02, lot.w * 0.29);
  const depth = Math.min(1.16, lot.d * 0.43);
  const plate = (
    dx: number,
    dz: number,
    lift: number,
    w: number,
    h: number,
    d: number,
    color: number,
  ) => {
    paint.part(
      'box',
      x + dx * Math.cos(pitch) + lift * Math.sin(pitch),
      level - dx * Math.sin(pitch) + lift * Math.cos(pitch),
      z + dz,
      w,
      h,
      d,
      color,
      0,
      0,
      -pitch,
    );
  };
  plate(0, 0, 0.092, span, 0.12, depth, palette.shutter);
  plate(0, 0, 0.159, span * 0.91, 0.022, depth * 0.92, palette.glass);
  plate(-span * 0.23, -depth * 0.23, 0.173, span * 0.4, 0.009, depth * 0.39, palette.reflection);
  plate(0, 0, 0.179, 0.035, 0.021, depth, palette.trim);
  plate(0, 0, 0.179, span, 0.021, 0.032, palette.trim);
}

function pediment(paint: Sculpt, lot: Building, y: number, rise: number, color: number) {
  const { trim } = palettes.europe;
  const { x, z, w, d } = lot;
  const front = z + d / 2 + 0.2;
  for (let step = 0; step < 4; step++) {
    const width = w * (0.94 - step * 0.14);
    const level = y + rise * step * 0.19;
    paint.box(x, level + rise * 0.086, front, width, rise * 0.2, 0.17, color);
    paint.box(x, level + rise * 0.18, front, width + 0.075, 0.05, 0.224, trim);
  }
  window(paint, x, y + rise * 0.27, front + 0.112, 0.23, 0.21, palettes.europe);
}

function flatRoof(paint: Sculpt, lot: Building, y: number, roof: number) {
  const { trim, glass, rim } = palettes.canada;
  const { x, z, w, d } = lot;
  paint.box(x, y, z, w + 0.19, 0.12, d + 0.19, roof);
  paint.box(x, y + 0.065, z, w - 0.15, 0.035, d - 0.14, trim);
  for (const side of [-1, 1]) {
    paint.box(x + (side * w) / 2, y + 0.09, z, 0.125, 0.17, d + 0.12, shade(roof, 0.86));
    paint.box(x, y + 0.09, z + (side * d) / 2, w, 0.17, 0.11, shade(roof, 0.86));
  }
  paint.box(x + w * 0.19, y + 0.16, z - d * 0.19, 0.27, 0.23, 0.36, rim);
  for (let vent = 0; vent < 3; vent++) {
    paint.box(x + w * 0.19, y + 0.19 + vent * 0.036, z - d * 0.19 + 0.186, 0.19, 0.013, 0.018, glass);
  }
}

function flowerbox(paint: Sculpt, x: number, y: number, z: number, palette: Palette) {
  paint.box(x, y, z, 0.41, 0.11, 0.16, rust);
  for (let i = 0; i < 3; i++) {
    const bloomX = x + (i - 1) * 0.115;
    paint.part('rock', bloomX, y + 0.088, z + 0.011, 0.16, 0.15, 0.13, palette.foliage[i]);
    paint.part('rock', bloomX, y + 0.142, z + 0.037, 0.095, 0.08, 0.08, i % 2 ? palette.trim : 0xef6b81);
  }
}

const neighbors = [
  { coat: 0x7d596a, scarf: 0xf0bc68, skin: 0x9f6b51, hair: 0x302a31 },
  { coat: 0x397d75, scarf: 0xf0d6aa, skin: 0xd79c75, hair: 0x5e4937 },
  { coat: 0xa66447, scarf: 0x78b7b9, skin: 0x875648, hair: 0x2d2929 },
] as const;

function occupiedWindow(paint: Sculpt, x: number, z: number, index: number, palette: Palette) {
  const { coat, scarf, skin, hair } = neighbors[index % neighbors.length];
  paint.box(x, 0.61, z + 0.06, 0.85, 0.82, 0.1, ink);
  paint.box(x, 0.61, z + 0.12, 0.73, 0.72, 0.04, palette.reflection);
  paint.part('bevel', x, 0.395, z + 0.17, 0.48, 0.29, 0.14, coat);
  paint.part('tube', x, 0.52, z + 0.19, 0.29, 0.08, 0.17, scarf);
  paint.part('ball', x, 0.676, z + 0.21, 0.337, 0.34, 0.2, skin);
  paint.part('ball', x, 0.785, z + 0.18, 0.35, 0.19, 0.22, hair);
  for (const side of [-1, 1]) {
    paint.box(x + side * 0.065, 0.668, z + 0.304, 0.04, 0.037, 0.021, ink);
    paint.box(x + side * 0.325, 0.61, z + 0.18, 0.071, 0.73, 0.08, palette.shutter);
    paint.part('ball', x + side * 0.21, 0.34, z + 0.29, 0.109, 0.097, 0.12, skin);
  }
  paint.box(x, 0.252, z + 0.2, 0.93, 0.087, 0.38, palette.trim);
}

export function house(paint: Sculpt, lot: Building, district: District, civic = false) {
  const { x, z, w, d } = lot;
  const palette = palettes[district];
  const style = Math.abs(Math.trunc(lot.style));
  const low = z > 3;
  const stories = low ? 1 : 2 + Number(district === 'canada' && !civic && style % 3 === 0);
  const wall = palette.plaster[style % palette.plaster.length];
  const roof = palette.roofs[style % palette.roofs.length];
  const wallH = 0.43 + stories * 0.68 + Number(civic) * 0.18;
  const front = z + d / 2;
  paint.box(x, 0.12, z, w + 0.12, 0.24, d + 0.12, shade(wall, 0.81));
  paint.box(x, wallH / 2, z, w, wallH, d, wall);
  brickwork(paint, lot, front + 0.008, district === 'croatia' ? 0.45 : wallH, wall);
  paint.box(x, wallH - 0.09, z, w + 0.11, 0.11, d + 0.11, palette.trim);
  for (const side of [-1, 1]) {
    paint.box(x + side * (w / 2 - 0.05), wallH / 2, front + 0.02, 0.1, wallH, 0.08, palette.trim);
  }

  // Copper downspout, collars and a casting line on the street-facing wall.
  const drainX = x + w * 0.42;
  paint.box(drainX, wallH * 0.47, front + 0.038, 0.07, wallH * 0.92, 0.04, shade(wall, 0.68));
  paint.part('tube', drainX - 0.033, wallH * 0.47, front + 0.07, 0.064, wallH * 0.94, 0.064, 0x69928a);
  for (const f of [0.19, 0.65])
    paint.box(drainX - 0.033, wallH * f, front + 0.07, 0.083, 0.036, 0.087, ink);

  const columns = Math.max(2, Math.floor(w / 0.6));
  const bays = w / (columns + 0.24);
  const shutters = district === 'croatia';
  for (let row = 0; row < stories; row++) {
    for (let bay = 0; bay < columns; bay++) {
      const u = x + (bay - (columns - 1) / 2) * bays;
      if (lot.inhabited && row === 0 && (bay === 0 || bay === columns - 1)) {
        // Part of the facade batch, with no labels or pavement interaction.
        const pair = district === 'croatia' ? 0 : district === 'europe' ? 1 : 2;
        const center = x + Math.sign(u - x) * (w / 2 - 0.5);
        occupiedWindow(paint, center, front, pair + Number(bay !== 0), palette);
        continue;
      }
      if (row === 0 && bay === Math.floor(columns / 2)) {
        paint.box(u, 0.42, front + 0.027, 0.36, 0.76, 0.07, shade(palette.trim, 0.9));
        paint.box(u, 0.39, front + 0.07, 0.27, 0.64, 0.035, civic ? palette.shutter : timber);
        paint.box(u - 0.077, 0.37, front + 0.094, 0.046, 0.037, 0.02, gold);
        continue;
      }
      const v = 0.66 + row * 0.66;
      window(paint, u, v, front + 0.029, 0.26, 0.35, palette, shutters);
      if ((bay + row + style) % 4 === 0) flowerbox(paint, u, v - 0.244, front + 0.129, palette);
    }
  }

  // Smaller side lights make the long buildings legible from the cross streets.
  for (const side of [-1, 1]) {
    for (let bay = 1; bay <= Math.floor(d / 0.79); bay++) {
      const v = z - d / 2 + (bay - 0.4) * 0.69;
      paint.box(x + (side * w) / 2, 0.75, v, 0.051, 0.36, 0.32, palette.trim);
      paint.box(x + side * (w / 2 + 0.027), 0.77, v, 0.019, 0.255, 0.217, palette.glass);
    }
  }

  // A small backlit enamel blade, seen edge-on from the opposite street.
  if (!low && (civic || style % 3 === 1)) {
    const sx = x - w * 0.38,
      sy = Math.min(1.34, wallH - 0.18);
    paint.box(sx, sy, front + 0.23, 0.041, 0.047, 0.47, ink);
    paint.box(sx, sy - 0.16, front + 0.34, 0.08, 0.26, 0.27, ink);
    paint.box(sx, sy - 0.16, front + 0.34, 0.086, 0.2, 0.21, palette.sign);
    paint.box(sx, sy - 0.16, front + 0.34, 0.09, 0.062, 0.135, palette.glass);
  }
  const rise = low
    ? 0.34
    : district === 'europe'
      ? 0.92 + (style % 2) * 0.17
      : 0.56 + (style % 2) * 0.22;
  if (district === 'canada') {
    flatRoof(paint, lot, wallH, roof);
  } else {
    pitchedRoof(paint, lot, wallH, rise, roof);
    if (!civic && style % 3 !== 2 && w >= 3 && d >= 2.5) rooflight(paint, lot, wallH, rise, palette);
    if (district === 'europe' && style % 3 !== 2) {
      pediment(paint, lot, wallH, rise, wall);
    } else if (district === 'croatia' && style % 3 === 2) {
      const u = x + w * 0.23;
      const base = wallH + rise * 0.49;
      paint.box(u, base, z + d * 0.35, 0.5, 0.31, 0.48, palette.trim);
      paint.part('ridge', u, base + 0.144, z + d * 0.35, 0.59, 0.25, 0.57, roof);
      window(paint, u, base, z + d * 0.35 + 0.247, 0.18, 0.19, palette, true);
    }
    paint.box(x - w * 0.29, wallH + rise * 0.57, z - d * 0.23, 0.22, 0.58, 0.25, shade(wall, 0.82));
    paint.box(
      x - w * 0.29,
      wallH + rise * 0.57 + 0.3,
      z - d * 0.23,
      0.28,
      0.072,
      0.31,
      shade(roof, 0.76),
    );
  }

  if (civic) {
    paint.box(x, 0.25, front + 0.12, w * 0.76, 0.12, 0.33, palette.trim);
    paint.box(x, wallH - 0.25, front + 0.083, w * 0.56, 0.17, 0.08, ink);
    for (let i = -2; i < 3; i++)
      paint.box(x + i * w * 0.071, wallH - 0.25, front + 0.128, w * 0.04, 0.045, 0.04, palette.sign);
  } else if (style % 3 === 1 && district !== 'canada') {
    const u = x - w * 0.19;
    const canopy = style % 2 ? palette.vehicle : palette.shutter;
    paint.part('box', u, 0.94, front + 0.21, w * 0.53, 0.07, 0.39, canopy, 0.12);
    for (let i = -2; i <= 2; i++) {
      const stripe = u + i * w * 0.094;
      paint.part('box', stripe, 0.982, front + 0.21, w * 0.035, 0.012, 0.39, palette.trim, 0.12);
    }
  }
}

function fountain(paint: Sculpt, lot: Building, stone: number) {
  const { x, z, w, d } = lot;
  const size = Math.min(w, d);
  paint.part('tube', x, 0.09, z, size * 0.96, 0.18, size * 0.96, shade(stone, 0.83));
  paint.part('tube', x, 0.22, z, size * 0.78, 0.23, size * 0.78, stone);
  paint.part('tube', x, 0.344, z, size * 0.65, 0.025, size * 0.65, palettes.croatia.vehicle);
  paint.part('tube', x, 0.49, z, 0.23, 0.34, 0.23, shade(stone, 0.86));
  paint.part('bevel', x, 0.7, z, 0.46, 0.1, 0.46, stone, Math.PI);
  paint.part('tube', x, 0.758, z, 0.34, 0.025, 0.34, water);
  paint.part('rock', x, 0.89, z, 0.19, 0.25, 0.19, 0x87d9d3);
  for (let s = 0; s < 12; s++) {
    const angle = (s * Math.PI) / 6;
    paint.part(
      'box',
      x + Math.cos(angle) * size * 0.354,
      0.35,
      z + Math.sin(angle) * size * 0.354,
      size * 0.04,
      0.025,
      size * 0.16,
      shade(stone, 1 + ((s % 3) - 1) * 0.06),
      0,
      -angle,
    );
  }
}

function unionSquare(paint: Sculpt, { x, z, w, d }: Building, stone: number) {
  for (const side of [-1, 1]) {
    paint.box(x, 0.025, z + side * (d / 2 - 0.18), w - 0.2, 0.05, 0.12, stone);
    paint.box(x + side * (w / 2 - 0.18), 0.025, z, 0.12, 0.05, d - 0.25, stone);
    paint.box(x + side * (w / 2 - 0.59), 0.18, z + d * 0.29, 0.77, 0.22, 0.37, timber);
    paint.box(x + side * (w / 2 - 0.59), 0.31, z + d * 0.29, 0.82, 0.084, 0.39, stone);
  }
  paint.part('bevel', x, 0.107, z, 1.21, 0.21, 1.21, stone);
  paint.box(x, 0.42, z, 0.73, 0.54, 0.65, shade(stone, 0.8));
  paint.box(x, 0.47, z + 0.336, 0.31, 0.18, 0.028, palettes.europe.sign);
  paint.part('rock', x, 0.99, z, 0.62, 0.74, 0.53, palettes.europe.roofs[1]);
}

function libraryCommons(paint: Sculpt, { x, z, w, d }: Building, stone: number) {
  paint.part('bevel', x, 0.103, z, w * 0.69, 0.19, d * 0.55, shade(stone, 0.81));
  paint.box(x, 0.22, z, w * 0.57, 0.065, d * 0.47, palettes.canada.rim);
  for (let i = 0; i < 3; i++) {
    const height = 0.53 + i * 0.21;
    const u = x + (i - 1) * 0.37;
    const paintwork = i === 1 ? palettes.canada.vehicle : palettes.canada.shutter;
    paint.part('box', u, height / 2 + 0.23, z, 0.24, height, 0.48, paintwork, 0, i * 0.19, 0.08);
    paint.box(u - 0.026, height + 0.23, z + 0.024, 0.23, 0.06, 0.41, stone);
  }
}

export function plaza(paint: Sculpt, lot: Building, district: District) {
  const stone = palettes[district].trim;
  if (district === 'croatia') fountain(paint, lot, stone);
  else if (district === 'europe') unionSquare(paint, lot, stone);
  else libraryCommons(paint, lot, stone);
}

export function condo(paint: Sculpt, lot: Building, index: number, district: District) {
  const { x, z, w, d } = lot;
  const stories = (z > 3 ? 3 : 5) + (index % 2);
  const height = stories * 0.53 + 0.34;
  const palette = palettes[district];
  const { rim, glass, trim, reflection, shutter } = palette;
  const snowy = district === 'canada';
  const spine = snowy ? palette.plaster[index % palette.plaster.length] : trim;
  paint.box(x, 0.16, z, w + 0.18, 0.31, d + 0.18, shutter);
  paint.box(x, height / 2, z, w * 0.94, height, d * 0.92, glass);
  paint.box(x - w * 0.29, (height + 0.33) / 2, z, w * 0.43, height + 0.33, d * 0.9, spine);
  paint.box(x, height + 0.04, z, w + 0.05, 0.13, d, rim);
  paint.box(x + w * 0.21, height + 0.16, z - d * 0.18, w * 0.35, 0.29, d * 0.46, shutter);
  if (snowy) paint.box(x, height + 0.113, z + d * 0.16, w * 0.96, 0.033, d * 0.61, trim);

  for (let i = 0; i < stories; i++) {
    const y = 0.37 + i * 0.53;
    paint.box(x + w * 0.18, y, z + d * 0.48, w * 0.64, 0.08, d * 0.18, trim);
    if (snowy) {
      paint.box(x + w * 0.41, y + 0.054, z + d * 0.51, w * 0.17, 0.033, d * 0.12, trim);
    }
    paint.box(x + w * 0.18, y + 0.13, z + d * 0.56, w * 0.59, 0.15, 0.028, reflection);
    for (let j = -1; j <= 1; j++) {
      paint.box(x + w * (0.12 + j * 0.18), y + 0.235, z + d * 0.468, 0.027, 0.39, 0.03, shutter);
    }
    window(paint, x - w * 0.31, y + 0.18, z + d * 0.46, Math.min(0.25, w * 0.19), 0.28, palette);
  }
}

export function tap(paint: Sculpt, { x, z }: Point, state: 'open' | 'closed' | 'frozen' = 'open') {
  const frame = state === 'open' ? blue : 0x77858c;
  const cap = state === 'frozen' ? 0xb8d3dd : state === 'closed' ? 0x8c7971 : water;
  paint.part('bevel', x, 0.086, z, 0.75, 0.17, 0.64, 0x788381);
  paint.box(x, 0.4, z, 0.31, 0.68, 0.31, frame);
  paint.part('bevel', x, 0.765, z, 0.43, 0.14, 0.42, frame);
  paint.box(x, 0.609, z + 0.183, 0.43, 0.13, 0.14, cap);
  paint.part('tube', x + 0.21, 0.58, z + 0.225, 0.085, 0.17, 0.085, shade(frame, 0.73));
  paint.box(x, 0.426, z + 0.162, 0.191, 0.201, 0.027, paper);
  if (state === 'frozen') {
    paint.part('rock', x, 0.847, z + 0.096, 0.34, 0.19, 0.26, cap);
    paint.part('rock', x + 0.174, 0.52, z + 0.239, 0.11, 0.34, 0.1, cap);
    paint.part('rock', x - 0.24, 0.102, z + 0.15, 0.39, 0.2, 0.34, 0xe6eeee);
  } else if (state === 'closed') {
    paint.box(x, 0.426, z + 0.19, 0.156, 0.121, 0.03, rust);
    paint.box(x, 0.426, z + 0.212, 0.103, 0.026, 0.015, paper);
  } else {
    paint.box(x, 0.425, z + 0.18, 0.043, 0.115, 0.018, blue);
    paint.box(x, 0.425, z + 0.19, 0.115, 0.043, 0.018, blue);
  }
}

export function tree(
  paint: Sculpt,
  x: number,
  z: number,
  size: number,
  district: District,
  seed: number,
) {
  const { foliage, trim } = palettes[district];
  const snowy = district === 'canada';
  paint.part('tube', x, size * 0.28, z, size * 0.115, size * 0.56, size * 0.115, 0x63594b);
  for (let i = 0; i < 3; i++) {
    const angle = i * 2.4 + seed;
    const u = snowy ? x : x + Math.sin(angle) * size * 0.25;
    const v = snowy ? z : z + Math.cos(angle) * size * 0.21;
    const spread = snowy ? size * (1 - i * 0.22) : size;
    const level = size * (snowy ? 0.5 + i * 0.32 : 0.64 + i * 0.13);
    paint.part(
      'rock',
      u,
      level,
      v,
      spread * 0.74,
      size * 0.79,
      spread * 0.68,
      foliage[i],
      snowy ? 0 : 0.3,
      angle,
    );
    if (snowy)
      paint.part(
        'rock',
        u - 0.034,
        level + size * 0.23,
        v,
        spread * 0.55,
        size * 0.34,
        spread * 0.48,
        trim,
      );
  }
}

export function bollard(paint: Sculpt, x: number, z: number, bright = false) {
  paint.part('tube', x, 0.16, z, 0.115, 0.3, 0.115, ink);
  paint.part('bevel', x, 0.32, z, 0.13, 0.071, 0.13, bright ? gold : 0x84968a);
  paint.part('tube', x, 0.061, z, 0.162, 0.055, 0.162, 0x8b8777);
}
