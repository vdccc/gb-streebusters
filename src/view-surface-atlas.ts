import * as T from 'three';
import { noise } from './view-craft';

const CELLS = 8;
const SIZE = 128;
// Sample inside a four-pixel guard band; even a distant tile can't borrow a bright
// stripe from its neighbor. The one ivory chip is reserved for untextured scenery.
export function atlasBounds(cell: number) {
  const x = (cell % CELLS) / CELLS;
  const y = 1 - Math.floor(cell / CELLS) / CELLS;
  const inset = 4 / (CELLS * SIZE);
  return [x + inset, y - 1 / CELLS + inset, x + 1 / CELLS - inset, y - inset] as const;
}

export const whiteChip = atlasBounds(0);

function roll(seed: number) {
  let bits = seed >>> 0;
  return () => {
    bits = (Math.imul(bits, 1664525) + 1013904223) >>> 0;
    return bits / 4294967296;
  };
}

function pigment(brightness: number) {
  const c = Math.round(brightness);
  return 'rgb(' + c + ',' + c + ',' + c + ')';
}

function asphalt(c: CanvasRenderingContext2D, id: number, rnd: () => number) {
  // Irregular aggregate, polished wheel tracks and tar repairs, without objects or lights.
  const aggregate = c.createImageData(SIZE, SIZE);
  for (let i = 0; i < aggregate.data.length; i += 4) {
    const x = (i / 4) % SIZE;
    const tread = Math.max(0, 1 - Math.min(Math.abs(x - 31), Math.abs(x - 94)) / 18);
    const v = 229 + (rnd() - 0.5) * 28 - 11 * tread;
    aggregate.data[i] = aggregate.data[i + 1] = aggregate.data[i + 2] = v;
    aggregate.data[i + 3] = 255;
  }
  // putImageData ignores transforms; draw the reusable tile in its own local canvas.
  c.putImageData(aggregate, 0, 0);
  if (id % 4 === 2) {
    c.strokeStyle = '#aaa7a1';
    c.lineWidth = 1.7;
    let x = 18 + rnd() * 36,
      y = 18 + rnd() * 24;
    c.beginPath();
    c.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += rnd() * 12 - 2;
      y += rnd() * 9 + 1;
      c.lineTo(x, y);
    }
    c.stroke();
  }
  if (id === 17) {
    c.save();
    c.translate(62, 64);
    c.fillStyle = '#494e50';
    c.beginPath();
    c.arc(0, 0, 23, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#f1ead5';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(0, 0, 21, 0.15, 3.9);
    c.stroke();
    c.fillStyle = '#919695';
    c.beginPath();
    c.arc(0, 0, 17, 0, Math.PI * 2);
    c.fill();
    c.rotate(-0.45);
    for (let y = -10; y <= 10; y += 5) {
      const w = Math.sqrt(140 - y * y);
      c.fillStyle = '#41494b';
      c.fillRect(-w, y, w * 2, 2.4);
    }
    c.restore();
  } else if (id === 18) {
    c.fillStyle = '#b7b9b6';
    c.fillRect(20, 33, 75, 58);
    c.strokeStyle = '#9b9e9a';
    c.lineWidth = 2;
    c.strokeRect(20, 33, 75, 58);
    c.strokeStyle = '#c9c9c1';
    c.lineWidth = 1.2;
    for (let i = 0; i < 13; i++) {
      const x = 24 + rnd() * 65,
        y = 38 + rnd() * 45;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 2, y + 1);
      c.stroke();
    }
  }
}

function masonry(c: CanvasRenderingContext2D, cobbled: boolean, rnd: () => number) {
  c.fillStyle = '#9f9e9a';
  c.fillRect(0, 0, SIZE, SIZE);
  const rows = cobbled ? 5 : 2;
  const width = cobbled ? 41 : 61;
  // The actual repeats are inside the guard band so mortar meets across world tiles.
  const span = SIZE - 8;
  const h = span / rows;
  for (let row = -1; row <= rows; row++) {
    for (let col = -1; col <= Math.ceil(span / width); col++) {
      const x = 4 + col * width + ((row & 1) * width) / 2;
      const y = 4 + row * h;
      c.fillStyle = pigment(241 + rnd() * 13);
      c.fillRect(x + 0.8, y + 0.7, width - 1.5, h - 1.6);
      c.fillStyle = pigment(215 + rnd() * 27);
      c.fillRect(x + 1.8, y + 2.1, width - 3.2, h - 3.7);
      c.fillStyle = pigment(164 + rnd() * 17);
      c.fillRect(x + 2, y + h - 2.6, width - 2.9, 1.4);
    }
  }
  c.fillStyle = 'rgba(77,70,62,0.12)';
  for (let i = 0; i < 475; i++) c.fillRect(rnd() * SIZE, rnd() * SIZE, 1 + rnd() * 1.2, 1);
}

function verge(c: CanvasRenderingContext2D, snow: boolean, rnd: () => number) {
  c.fillStyle = snow ? '#f5f7f5' : '#f1f3eb';
  c.fillRect(0, 0, SIZE, SIZE);
  // Tiny tuft clusters or wind-combed snow. Painted, then mip-filtered; no grass meshes.
  for (let i = 0; i < (snow ? 26 : 84); i++) {
    const x = rnd() * SIZE,
      y = rnd() * SIZE;
    c.lineWidth = snow ? 1.8 : 1;
    c.strokeStyle = snow ? 'rgba(147,171,185,0.27)' : 'rgba(80,113,77,0.28)';
    c.beginPath();
    if (snow) {
      c.moveTo(x, y);
      c.quadraticCurveTo(x + 4, y - 2, x + 7 + rnd() * 7, y - 1);
    } else {
      c.moveTo(x - 2, y - 2);
      c.lineTo(x, y + 1);
      c.lineTo(x + 1.6, y - 3);
    }
    c.stroke();
  }
}

export class SurfaceAtlas {
  readonly material: T.MeshLambertMaterial;
  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE * CELLS;
    const ctx = canvas.getContext('2d')!;
    const tile = document.createElement('canvas');
    tile.width = tile.height = SIZE;
    const c = tile.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let id = 1; id < 51; id++) {
      const rnd = roll(id * 8971);
      if (id <= 18) asphalt(c, id, rnd);
      else if (id < 35) masonry(c, id >= 27, rnd);
      else verge(c, id >= 43, rnd);
      ctx.drawImage(tile, (id % CELLS) * SIZE, Math.floor(id / CELLS) * SIZE);
    }
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 2;
    this.material = new T.MeshLambertMaterial({ map: texture, vertexColors: true, flatShading: true });
  }
  dispose() {
    this.material.map?.dispose();
    this.material.dispose();
  }
}

export function roadChip(x: number, z: number) {
  const detail = noise(x, z, 132);
  if (detail < 0.022) return 17;
  if (detail > 0.956) return 18;
  return 1 + Math.floor(noise(x, z, 120) * 16);
}
