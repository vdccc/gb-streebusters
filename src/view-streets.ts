import * as T from 'three';
import type { District, DistrictMap, GameView, Ground, Objective, Point, Tile } from './model';
import { previewRoad, streetWidths, WIDTH } from './world';
import { outsideTown, shoreDistance, shoreRadius } from './island';
import { IslandCoast, paintSeamarks } from './view-coast';
import { atlasBounds, roadChip, SurfaceAtlas, whiteChip } from './view-surface-atlas';
import { expandedDistrict } from './district-preview';
import { bollard, condo, house, palettes, plaza, tap, tree } from './view-architecture';
import {
  blue,
  clay,
  gold,
  GroundBatch,
  ink,
  noise,
  paper,
  position,
  rust,
  Sculpt,
  sculpt,
  shade,
  smooth,
  water,
  type SculptMesh,
} from './view-craft';

const earth = 0xa1866c;
const rail = 0x484945;
const stripe = 0xefd4a1;

function paver(paint: Sculpt, tile: Tile, color: number, district: District) {
  const { x, z } = tile;
  const cell = (district === 'europe' ? 27 : 19) + Math.floor(noise(x, z, 11) * 8);
  paint.tile(x, 0.002, z, shade(color, 0.98 + noise(x, z, 4) * 0.07), atlasBounds(cell));
}

function roadTile(paint: Sculpt, tile: Tile, color: number, district: District) {
  const { x, z, ground } = tile;
  const across = expandedDistrict
    ? previewRoad(tile).alongX
    : Math.abs(z) < streetWidths[district].cross || ground === 'rail';
  paint.tile(
    x,
    -0.005,
    z,
    shade(color, 0.97 + noise(x, z, 4) * 0.055),
    atlasBounds(roadChip(x, z)),
    across,
  );
  if (expandedDistrict) {
    const { alongZ, alongX, streetX, streetZ } = previewRoad(tile);
    if (alongZ && !alongX && x === streetX + 0.5 && Math.floor(z) % 2 === 0)
      paint.box(streetX, 0.006, z, 0.067, 0.009, 0.68, stripe);
    else if (alongX && !alongZ && z === streetZ - 0.5 && Math.floor(x) % 2 === 0)
      paint.box(x, 0.006, streetZ, 0.68, 0.009, 0.067, stripe);
    if (alongZ && Math.abs(z - streetZ) === 1.5)
      for (const u of [-0.32, 0, 0.32]) paint.box(x + u, 0.008, z, 0.13, 0.01, 0.54, 0xe2d6bb);
    return;
  }
  const { avenue: avenueWidth, cross: crossWidth } = streetWidths[district];
  const avenue = Math.abs(x) < avenueWidth;
  const crossing = Math.abs(z) < crossWidth;
  if (ground === 'rail') {
    for (const side of [-0.25, 0.25]) {
      paint.box(x, 0.008, z + side, 1, 0.011, 0.075, rail);
      paint.box(x, 0.017, z + side, 1, 0.009, 0.026, 0xb3a68e);
    }
    for (const side of [-0.31, 0.29]) paint.box(x + side, 0.003, z, 0.072, 0.011, 0.78, 0x655b50);
  } else if (avenue && !crossing && x === 0.5 && Math.floor(z) % 2 === 0) {
    const lane = district === 'canada' ? 0xf0c34c : 0xe7d5a5;
    paint.box(0, 0.006, z, 0.067, 0.009, 0.68, lane);
    if (district === 'canada') paint.box(0.13, 0.006, z, 0.04, 0.009, 0.68, lane);
  } else if (crossing && !avenue && z === -0.5 && Math.floor(x) % 2 === 0) {
    paint.box(x, 0.005, 0, 0.61, 0.009, 0.057, stripe);
  }
  if (avenue && Math.abs(z) === crossWidth + 0.5) {
    for (const u of [-0.32, 0, 0.32]) paint.box(x + u, 0.008, z, 0.14, 0.01, 0.54, 0xe2d6bb);
  }
  if (district === 'canada' && avenue && !crossing && Math.abs(x) === avenueWidth - 0.5) {
    const width = 0.14 + noise(x, z, 7) * 0.2;
    paint.box(x + Math.sign(x) * 0.28, 0.003, z, width, 0.012, 0.98, 0xa2b4bc);
  }
}

function garden(paint: Sculpt, tile: Tile, color: number, district: District) {
  const { x, z } = tile;
  const variety = noise(x, z, 13);
  const snow = district === 'canada';
  const cell = (snow ? 43 : 35) + Math.floor(variety * 8);
  // A soft tide of color across the verge, not a random checkerboard.
  const wash = Math.sin(x * 0.52 + z * 0.28) * 0.04 + Math.cos(z * 0.64 - x * 0.18) * 0.025;
  paint.tile(x, -0.001, z, shade(color, 0.98 + wash + variety * 0.04), atlasBounds(cell));
  if (tile.solid) {
    if (snow) snowPile(paint, tile);
    return;
  }
  if (variety < 0.12) {
    const size = z < 0 && Math.abs(x) > 12 ? 1.2 + variety : 0.33 + variety;
    tree(paint, x + 0.24, z - 0.18, size, snow, variety * 30);
  } else if (variety > 0.67) {
    for (let i = 0; i < 3; i++) {
      const u = x + noise(x, z, i + 7) * 0.58 - 0.29;
      const v = z + noise(x, z, i + 31) * 0.58 - 0.29;
      paint.part(
        'rock',
        u,
        0.054,
        v,
        0.29,
        0.15,
        0.2,
        snow ? 0xe0e7e2 : shade(color, 0.61 + i * 0.09),
        0,
        i,
      );
    }
  }
}

function trench(paint: Sculpt, { x, z }: Point) {
  paint.box(x, -0.039, z, 0.996, 0.071, 0.996, shade(earth, 0.83 + noise(x, z, 77) * 0.21));
  for (const side of [-0.24, 0.24])
    paint.box(x + side, 0.008, z, 0.105, 0.011, 0.93, shade(earth, 0.74));
  if (noise(x, z, 78) > 0.67) paint.part('rock', x - 0.24, 0.06, z + 0.26, 0.19, 0.16, 0.21, 0x766f64);
}

function frame(paint: Sculpt, district: District) {
  const snowy = district === 'canada';
  for (const x of [-14.04, -7.9, -3.2, 3.9, 8.6, 14.06]) {
    tree(paint, x, -11.39, 0.87 + noise(x, -11.39, 3) * 0.53, snowy, x * 2);
    bollard(paint, x + 0.44, -11.36);
  }
  for (const x of [-13.7, -5.3, 5.75, 12.35]) {
    tree(paint, x, 11.2, 0.54 + noise(x, 11.2, 3) * 0.28, snowy, x * 3);
    bollard(paint, x + 0.56, 11.47);
  }
  if (district === 'europe') streetcar(paint);
}

function harbor(paint: Sculpt) {
  for (const { angle, c } of [
    { angle: 2.72, c: 0xc36c48 },
    { angle: -0.35, c: 0xdec89e },
  ]) {
    const r = shoreRadius(angle) + 3.5;
    const x = r * Math.cos(angle),
      z = r * Math.sin(angle);
    const deck = -0.41;
    paint.part('bevel', x, deck - 0.11, z, 0.88, 0.27, 2.21, c, Math.PI, 0.05);
    paint.part('bevel', x, deck + 0.029, z, 0.73, 0.073, 1.97, 0xe9d8b6);
    paint.box(x, deck + 0.055, z + 0.19, 0.51, 0.05, 0.82, 0x806054);
    paint.box(x, deck + 0.395, z + 0.17, 0.044, 0.7, 0.047, paper);
    paint.part('ridge', x + 0.13, deck + 0.167, z + 0.14, 0.43, 0.52, 0.028, 0xeddbc2, 0, 0, -0.19);
    for (let i = 0; i < 3; i++)
      paint.box(x - 0.29 + i * 0.29, -0.47, z + 1.25, 0.192, 0.02, 0.09 + i * 0.06, 0x81a8a4);
  }
}

function streetcar(paint: Sculpt) {
  const x = 16.8;
  const z = -2.5;
  for (const side of [-0.25, 0.25]) paint.box(x, 0.04, z + side, 3.3, 0.06, 0.048, 0x6d6c5a);
  paint.box(x, 0.45, z, 2.65, 0.34, 0.78, 0xb57b3b);
  paint.box(x, 0.74, z, 2.49, 0.43, 0.77, 0xdfbd7b);
  paint.box(x, 0.97, z, 2.54, 0.12, 0.87, 0x565e54);
  for (let i = -3; i <= 3; i++) {
    paint.box(x + i * 0.33, 0.74, z + 0.391, 0.23, 0.24, 0.034, 0x3e5554);
    paint.box(x + i * 0.33, 0.57, z + 0.404, 0.22, 0.031, 0.035, paper);
  }
  for (const side of [-0.82, 0.82])
    paint.part('tube', x + side, 0.23, z + 0.22, 0.27, 0.61, 0.27, ink, Math.PI / 2);
  for (const side of [-0.28, 0.29])
    paint.part('box', x + side, 1.16, z, 0.42, 0.047, 0.035, ink, 0, 0, side > 0 ? -0.67 : 0.67);
  paint.box(x, 1.336, z, 0.45, 0.046, 0.08, ink);
}

function snowPile(paint: Sculpt, { x, z }: Point) {
  for (let i = 0; i < 3; i++) {
    const dx = (i - 1) * 0.31;
    const dz = (noise(x, z, 40 + i) - 0.5) * 0.41;
    const height = 0.28 + noise(x, z, i) * 0.29;
    const tone = shade(0xe4eeed, 0.88 + i * 0.055);
    paint.part('rock', x + dx, height * 0.37, z + dz, 0.6, height, 0.73, tone, 0, i);
  }
}

function entrance(paint: Sculpt, gate: Point) {
  const side = Math.abs(gate.x) > Math.abs(gate.z);
  const sign = Math.sign(side ? gate.x : gate.z);
  const x = gate.x + (side ? sign * 0.37 : 0);
  const z = gate.z + (side ? 0 : sign * 0.37);
  const width = side ? 3 : 2.67;
  const angle = side ? (-sign * Math.PI) / 2 : sign > 0 ? Math.PI : 0;
  const tangentX = side ? 0 : 1;
  const tangentZ = side ? 1 : 0;
  paint.part('box', x, 0.065, z, width, 0.13, 0.32, ink, 0, angle);
  for (let i = -3; i <= 3; i++) {
    const u = x + tangentX * i * 0.35;
    const v = z + tangentZ * i * 0.35;
    paint.part('box', u, 0.136, v, 0.18, 0.018, 0.265, gold, 0, angle + 0.26);
  }
  for (const offset of [-width * 0.53, width * 0.53]) {
    const u = x + tangentX * offset;
    const v = z + tangentZ * offset;
    paint.part('bevel', u, 0.24, v, 0.48, 0.47, 0.54, ink);
    paint.box(u, 0.52, v, 0.24, 0.15, 0.27, 0xc15f46);
    paint.box(u, 0.607, v, 0.27, 0.035, 0.31, gold);
  }
}

function clanker(paint: Sculpt, { x, z }: Point) {
  paint.part('bevel', x, 0.13, z, 0.86, 0.22, 0.66, ink);
  paint.box(x, 0.5, z, 0.72, 0.72, 0.51, clay);
  paint.box(x, 0.82, z, 0.9, 0.41, 0.57, paper);
  paint.box(x, 0.802, z + 0.297, 0.72, 0.29, 0.04, ink);
  paint.box(x, 0.808, z + 0.324, 0.6, 0.21, 0.025, 0x75463b);
  paint.box(x - 0.183, 0.805, z + 0.343, 0.044, 0.123, 0.018, paper);
  paint.part('box', x - 0.111, 0.808, z + 0.343, 0.065, 0.031, 0.018, paper, 0, 0, -0.5);
  paint.box(x + 0.053, 0.836, z + 0.343, 0.169, 0.021, 0.018, paper);
  paint.box(x + 0.02, 0.779, z + 0.343, 0.103, 0.021, 0.018, clay);
  paint.box(x + 0.28, 1.1, z - 0.1, 0.031, 0.22, 0.031, ink);
  paint.part('ball', x + 0.28, 1.25, z - 0.1, 0.105, 0.105, 0.105, clay);
  paint.box(x, 0.48, z + 0.273, 0.45, 0.12, 0.039, paper);
  paint.box(x + 0.063, 0.48, z + 0.3, 0.21, 0.024, 0.018, clay);
}

function scars(paint: Sculpt, objective: Objective) {
  const { x, z, w, d } = objective;
  for (let i = 0; i < 14; i++) {
    const u = noise(x, z, 100 + i) - 0.5;
    const v = noise(x, z, 200 + i) - 0.5;
    const h = Math.max(0.22, 0.72 - Math.hypot(u, v));
    const color = i % 3 ? 0x958876 : 0x885149;
    paint.part('rock', x + u * w, h / 2, z + v * d, 0.62, h, 0.55, color, 0.35, i * 0.57);
  }
  for (const offset of [-0.41, 0.41]) {
    paint.box(x + offset * w, 0.33, z + d / 2, 0.08, 0.68, 0.1, ink);
  }
  paint.box(x, 0.53, z + d / 2, w * 0.85, 0.23, 0.096, rust);
  for (let i = -3; i < 4; i++) {
    paint.part('box', x + i * 0.35, 0.53, z + d / 2 + 0.056, 0.15, 0.23, 0.024, gold, 0, 0, -0.32);
  }
}

function worksite(paint: Sculpt, { x, z, w, d }: Objective) {
  paint.box(x, 0.041, z, w * 0.97, 0.096, d * 0.97, earth);
  paint.box(x, 0.17, z, w * 0.55, 0.27, d * 0.53, 0x8c9491);
  for (const side of [-1, 1]) {
    const u = x + side * w * 0.34;
    paint.box(u, 0.82, z - d * 0.32, 0.12, 1.64, 0.12, rust);
    paint.box(u, 0.82, z + d * 0.32, 0.12, 1.64, 0.12, rust);
    paint.box(u, 1.47, z, 0.12, 0.12, d * 0.69, gold);
    paint.box(u, 0.55, z, 0.12, 0.12, d * 0.69, gold);
    paint.box(u, 0.18, z + d * 0.32, 0.29, 0.36, 0.28, ink);
  }
  paint.box(x, 1.47, z - d * 0.32, w * 0.72, 0.12, 0.12, gold);
  paint.box(x, 0.55, z + d * 0.32, w * 0.73, 0.19, 0.12, rust);
  for (let i = -3; i <= 3; i++) {
    paint.part('box', x + i * w * 0.094, 0.55, z + d * 0.32 + 0.065, 0.1, 0.17, 0.022, gold, 0, 0, -0.3);
  }
}

function placard(title: string, index: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 92;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#263d40';
  ctx.fillRect(0, 0, 512, 92);
  ctx.fillStyle = '#f6eacf';
  ctx.fillRect(4, 4, 504, 84);
  ctx.fillStyle = '#e6ab44';
  ctx.fillRect(4, 4, 79, 84);
  ctx.fillStyle = '#263d40';
  ctx.font = 'bold 43px monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(String(index + 1).padStart(2, '0'), 44, 49);
  ctx.textAlign = 'left';
  ctx.font = 'bold 39px sans-serif';
  ctx.fillText(title, 100, 48, 390);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const marker = new T.Sprite(new T.SpriteMaterial({ map, depthTest: false, depthWrite: false }));
  marker.renderOrder = 8;
  marker.scale.set(3.55, 0.638, 1);
  return marker;
}

const barQuad = new T.PlaneGeometry(1, 1);
const darkBar = new T.MeshBasicMaterial({ color: ink, depthWrite: false, depthTest: false });

class Property {
  readonly group = new T.Group();
  private readonly original: SculptMesh;
  private readonly closed: SculptMesh;
  private readonly site: SculptMesh;
  private readonly towers: SculptMesh;
  private readonly marker: T.Sprite;
  private readonly back: T.Mesh;
  private readonly fill: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>;

  constructor(lot: Objective, index: number, district: District, facing: T.Quaternion) {
    this.original = sculpt((paint) => {
      if (index === 2) plaza(paint, lot, district);
      else house(paint, lot, district, true);
    });
    this.closed = sculpt((paint) => scars(paint, lot));
    this.site = sculpt((paint) => worksite(paint, lot));
    this.towers = sculpt((paint) => condo(paint, lot, index, district === 'canada'));
    this.marker = placard(lot.name, index);
    const markerY = index === 2 ? 1.65 : 3.16;
    position(this.marker, lot, markerY);
    this.back = new T.Mesh(barQuad, darkBar);
    this.fill = new T.Mesh(
      barQuad,
      new T.MeshBasicMaterial({ color: gold, depthTest: false, depthWrite: false }),
    );
    for (const bar of [this.back, this.fill]) {
      bar.quaternion.copy(facing);
      position(bar, lot, markerY - 0.39);
      bar.position.z += 0.06;
    }
    this.back.scale.set(3.55, 0.17, 1);
    this.fill.scale.set(3.44, 0.093, 1);
    this.back.renderOrder = 8;
    this.fill.renderOrder = 9;
    this.group.add(
      this.original,
      this.closed,
      this.site,
      this.towers,
      this.marker,
      this.back,
      this.fill,
    );
  }

  update(lot: Objective, stamp: number, reduced: boolean, title: boolean, integrity: boolean) {
    const progress = smooth(0.31, 0.72, stamp);
    const active = lot.hp > 0;
    const rising = progress > 0;
    this.original.visible = active && !lot.construction && !rising;
    this.closed.visible = !active && !lot.construction && !rising;
    this.site.visible = Boolean(lot.construction) && !rising;
    this.towers.visible = rising;
    this.towers.scale.y = reduced ? 1 : 0.16 + progress * 0.84;
    this.marker.visible = !rising && !title;
    this.back.visible = this.fill.visible = !rising && !title && integrity;
    const hp = Math.max(0, lot.hp / lot.capacity);
    this.fill.scale.x = 3.44 * hp;
    this.fill.position.x = lot.x - 1.72 * (1 - hp);
    this.fill.material.color.setHex(hp > 0.55 ? gold : hp > 0.25 ? 0xe38143 : rust);
    this.marker.material.color.setHex(lot.construction ? 0xf2bc71 : active ? 0xffffff : 0xd08b77);
  }

  dispose() {
    this.original.geometry.dispose();
    this.closed.geometry.dispose();
    this.site.geometry.dispose();
    this.towers.geometry.dispose();
    this.marker.material.map?.dispose();
    this.marker.material.dispose();
    this.fill.material.dispose();
  }
}

const pavement: Record<Ground, (p: Sculpt, tile: Tile, district: District) => void> = {
  road: (p, tile, district) => roadTile(p, tile, palettes[district].road, district),
  rail: (p, tile, district) => roadTile(p, tile, palettes[district].road, district),
  paving: (p, tile, district) => paver(p, tile, palettes[district].stone, district),
  garden: (p, tile, district) => garden(p, tile, palettes[district].green, district),
  construction: trench,
};

function districtLandmarks(paint: Sculpt) {
  // Benches mark the lawn to the south; a flat roof and shutter doors mark the depot.
  for (const x of [-3.1, 3.1]) {
    const z = 18.9;
    paint.box(x, 0.29, z, 1.2, 0.12, 0.33, 0x855b49);
    paint.box(x, 0.48, z - 0.15, 1.2, 0.21, 0.07, 0x855b49);
    for (const dx of [-0.42, 0.42]) paint.box(x + dx, 0.15, z, 0.07, 0.31, 0.26, ink);
  }
  for (const [x, z] of [
    [-3.7, 20.7],
    [3.7, 21.3],
    [3.5, 16.7],
  ])
    tree(paint, x, z, 0.86, false, x);
}

function depot(paint: Sculpt, { x, z, w, d }: DistrictMap['buildings'][number]) {
  const door = z + d / 2;
  paint.box(x, 0.97, z, w, 1.93, d, 0xd9c7a6);
  paint.box(x, 1.96, z, w + 0.24, 0.19, d + 0.24, 0x667678);
  paint.box(x, 1.78, door + 0.02, w + 0.02, 0.1, 0.07, 0xad8a59);
  for (const shift of [-2, 0, 2]) {
    paint.box(x + shift, 0.72, door + 0.05, 1.54, 1.44, 0.07, 0x415761);
    for (let slat = 1; slat < 6; slat++)
      paint.box(x + shift, slat * 0.21, door + 0.095, 1.5, 0.028, 0.025, 0x697b7e);
    paint.box(x + shift, 1.53, door + 0.08, 0.29, 0.09, 0.055, gold);
  }
}

function environment(map: DistrictMap) {
  return sculpt((paint) => {
    paintSeamarks(paint);
    if (map.district === 'croatia') harbor(paint);
    if (expandedDistrict) {
      districtLandmarks(paint);
      // Bays and paths reach past the camera instead of using the arena's internal barricades.
      for (let x = -29; x < 30; x += 4) {
        bollard(paint, x, 22.7);
        if (Math.abs(x) > 3) tree(paint, x, -22.1, 0.69, false, x);
      }
    } else {
      frame(paint, map.district);
    }
    for (const gate of map.gates) entrance(paint, gate);
    clanker(paint, map.helper);
  });
}

const terrainChunkSize = WIDTH * 4;

class Terrain {
  readonly group = new T.Group();
  private readonly ground: Ground[];
  private readonly chunks: SculptMesh[];
  private readonly atlas = new SurfaceAtlas();

  constructor(private readonly map: DistrictMap) {
    this.ground = map.tiles.map((tile) => tile.ground);
    const count = Math.ceil(map.tiles.length / terrainChunkSize);
    this.chunks = Array.from({ length: count }, (_, i) => this.paintChunk(i));
    this.group.add(...this.chunks);
  }

  update() {
    const { tiles } = this.map;
    let dirty = 0;
    for (let i = 0; i < tiles.length; i++) {
      const { ground } = tiles[i];
      if (ground === this.ground[i]) continue;
      this.ground[i] = ground;
      dirty |= 1 << Math.floor(i / terrainChunkSize);
      // The next row's warning boards depend on the surface directly behind them.
      if (i + WIDTH < tiles.length) dirty |= 1 << Math.floor((i + WIDTH) / terrainChunkSize);
    }

    for (let i = 0; dirty && i < this.chunks.length; i++) {
      const bit = 1 << i;
      if (!(dirty & bit)) continue;
      dirty ^= bit;
      const chunk = this.chunks[i];
      chunk.geometry.dispose();
      this.group.remove(chunk);
      this.chunks[i] = this.paintChunk(i);
      this.group.add(this.chunks[i]);
    }
  }

  private paintChunk(chunk: number) {
    const { district, tiles } = this.map;
    const start = chunk * terrainChunkSize;
    const end = Math.min(tiles.length, start + terrainChunkSize);
    const paint = new Sculpt(this.atlas.material, [
      (whiteChip[0] + whiteChip[2]) / 2,
      (whiteChip[1] + whiteChip[3]) / 2,
    ]);
    for (let i = start; i < end; i++) {
      const tile = tiles[i];
      if (outsideTown(tile)) {
        const beach = shoreDistance(tile);
        if (beach < 0) continue;
        const winter = district === 'canada';
        // Simple, low-poly outer terrain. Keep the busy atlas details in the streets.
        const rough = noise(tile.x, tile.z, 67);
        const hue =
          tile.ground === 'garden'
            ? winter
              ? 0xb2c6bd
              : 0x96a67c
            : tile.ground === 'road'
              ? winter
                ? 0x9baba7
                : 0xbcaa88
              : winter
                ? 0xc5cfc4
                : 0xe3cca0;
        paint.tile(
          tile.x,
          -0.003,
          tile.z,
          shade(hue, 0.97 + rough * 0.055),
          atlasBounds((tile.ground === 'garden' ? (winter ? 43 : 35) : 19) + Math.floor(rough * 8)),
        );
        if (tile.ground === 'garden' && rough > 0.976) {
          tree(paint, tile.x, tile.z, 0.41 + noise(tile.x, tile.z, 7) * 0.33, winter, rough * 20);
        } else if (tile.ground === 'garden' && rough < 0.065) {
          paint.part('rock', tile.x, 0.07, tile.z, 0.3, 0.2, 0.39, shade(hue, 0.8), 0, rough * 32);
        }
        continue;
      }
      pavement[tile.ground](paint, tile, district);
      if (tile.solid || tile.ground !== 'construction' || tiles[i - WIDTH]?.ground === 'construction')
        continue;
      if (i % 2 === 0) bollard(paint, tile.x, tile.z - 0.41, true);
      paint.box(tile.x + 0.25, 0.07, tile.z - 0.41, 0.45, 0.13, 0.1, 0xcf945a);
    }
    return paint.mesh();
  }

  dispose() {
    for (const chunk of this.chunks) chunk.geometry.dispose();
    this.atlas.dispose();
  }
}

function grimeStamp() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const pixels = c.createImageData(size, size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5 - size / 2) / (size / 2),
        z = (j + 0.5 - size / 2) / (size / 2);
      const edge = 0.72 + Math.sin(x * 11 + z * 2) * 0.12 + Math.cos(z * 18 - x * 4) * 0.065;
      const grit = noise(i, j, 315);
      const fade = T.MathUtils.clamp((edge - Math.hypot(x, z)) * 11 + (grit - 0.5) * 1.25, 0, 1);
      const k = (j * size + i) * 4;
      pixels.data[k] = pixels.data[k + 1] = pixels.data[k + 2] = 255;
      pixels.data[k + 3] = 255 * fade * (0.62 + 0.38 * grit);
    }
  c.putImageData(pixels, 0, 0);
  return new T.CanvasTexture(canvas);
}

class SurfaceState {
  readonly group = new T.Group();
  private readonly dirt: GroundBatch;
  private readonly claims: GroundBatch;
  private readonly state: Uint16Array;

  constructor(size: number) {
    this.dirt = new GroundBatch(size * 2, 0.76, 2);
    this.dirt.mesh.material.map = grimeStamp();
    this.claims = new GroundBatch(size * 3, 0.78, 4);
    this.state = new Uint16Array(size);
    this.group.add(this.dirt.mesh, this.claims.mesh);
  }

  update(tiles: Tile[]) {
    let changed = false;
    for (let i = 0; i < tiles.length; i++) {
      const { dirt, claimed } = tiles[i];
      const key = Math.min(7, Math.ceil(dirt * 7)) | (claimed ? 64 : 0);
      if (key === this.state[i]) continue;
      this.state[i] = key;
      changed = true;
    }
    if (!changed) return;

    let d = 0;
    let c = 0;
    for (let i = 0; i < tiles.length; i++) {
      const state = this.state[i];
      if (!state) continue;
      const { x, z } = tiles[i];
      const grime = state & 7;
      if (grime) {
        const color = shade(0x714734, 1.21 - grime * 0.047);
        this.dirt.at(d++, x, 0.024, z + 0.043, 0.24 + grime * 0.105, 0.35 + grime * 0.073, color, 0.08);
        this.dirt.at(
          d++,
          x + 0.21,
          0.025,
          z - 0.226,
          0.18 + grime * 0.035,
          0.16 + grime * 0.036,
          color,
          -0.25,
        );
      }
      if (state & 64) {
        this.claims.at(c++, x, 0.038, z, 0.108, 0.86, rust, Math.PI / 4);
        this.claims.at(c++, x + 0.263, 0.038, z - 0.263, 0.091, 0.47, rust, Math.PI / 4);
        this.claims.at(c++, x - 0.263, 0.038, z + 0.263, 0.091, 0.47, rust, Math.PI / 4);
      }
    }
    this.dirt.show(d);
    this.claims.show(c);
  }

  dispose() {
    this.dirt.mesh.material.map?.dispose();
    this.dirt.dispose();
    this.claims.dispose();
  }
}

let shadowTexture: T.CanvasTexture | undefined;

function lotShadows(map: DistrictMap) {
  if (!shadowTexture) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = ctx.shadowColor = '#fff';
    ctx.shadowBlur = 20;
    ctx.fillRect(22, 22, 52, 52);
    shadowTexture = new T.CanvasTexture(canvas);
  }

  const lots = [...map.buildings, ...map.objectives];
  const shadows = new GroundBatch(lots.length, 0.32);
  shadows.mesh.material.map = shadowTexture;
  for (let i = 0; i < lots.length; i++) {
    const { x, z, w, d } = lots[i];
    shadows.at(i, x + 0.62, 0.006, z - 0.47, w * 1.96 + 0.61, d * 1.88 + 0.52, ink);
  }
  shadows.show(lots.length);
  return shadows;
}

const fountainSpray = new T.OctahedronGeometry(1);
const fountainLight = new T.MeshBasicMaterial({ color: water });

export class DistrictScene {
  readonly group = new T.Group();
  private readonly scenery: SculptMesh;
  private readonly coast: IslandCoast;
  private nextTerrainCheck = 0;
  private nextSurfaceCheck = 0;
  private readonly terrain: Terrain;
  private readonly blocks: SculptMesh;
  private readonly newBlocks: SculptMesh;
  private readonly properties: Property[];
  private readonly spray?: T.InstancedMesh<T.OctahedronGeometry, T.MeshBasicMaterial>;
  private readonly pump = new T.Object3D();
  private readonly shades: GroundBatch;
  private readonly taps: SculptMesh[][];
  private readonly supplies: GroundBatch;
  private readonly surface: SurfaceState;

  constructor(
    readonly map: DistrictMap,
    labelFacing: T.Quaternion,
  ) {
    this.coast = new IslandCoast(map.district);
    this.scenery = environment(map);
    this.terrain = new Terrain(map);
    const snow = map.district === 'canada';
    this.blocks = sculpt((paint) => {
      map.buildings.forEach((lot, index) => {
        if (expandedDistrict && lot.style === 3) depot(paint, lot);
        else if (snow && lot.style !== 1) condo(paint, lot, index, snow);
        else house(paint, lot, map.district);
      });
    });
    this.newBlocks = sculpt((paint) =>
      map.buildings.forEach((lot, index) => condo(paint, lot, index, snow)),
    );
    this.properties = map.objectives.map((lot, i) => new Property(lot, i, map.district, labelFacing));
    this.taps = map.taps.map((at) => [
      sculpt((p) => tap(p, at)),
      sculpt((p) => tap(p, at, snow ? 'frozen' : 'closed')),
    ]);
    this.surface = new SurfaceState(map.tiles.length);
    this.shades = lotShadows(map);
    if (map.district === 'croatia') {
      this.spray = new T.InstancedMesh(fountainSpray, fountainLight, 6);
      this.spray.frustumCulled = false;
      this.spray.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.group.add(this.spray);
    }
    this.supplies = new GroundBatch(map.taps.length * 3 + 2, 1, 1);
    this.group.add(
      this.scenery,
      this.coast.group,
      this.terrain.group,
      this.blocks,
      this.newBlocks,
      this.surface.group,
      this.supplies.mesh,
      this.shades.mesh,
    );
    for (const property of this.properties) this.group.add(property.group);
    for (const pair of this.taps) this.group.add(...pair);
    const helperIndex = map.taps.length * 3;
    this.supplies.at(helperIndex, map.helper.x, 0.013, map.helper.z, 0.92, 0.91, ink);
    this.supplies.at(helperIndex + 1, map.helper.x, 0.015, map.helper.z, 0.76, 0.75, gold);
    this.updateTaps();
  }

  update(game: GameView, time: number, reduced: boolean, title = false) {
    const { stamp } = game;
    const progress = smooth(0.42, 0.83, stamp);
    this.blocks.visible = progress === 0;
    this.newBlocks.visible = progress > 0;
    this.newBlocks.scale.y = reduced ? 1 : 0.4 + progress * 0.6;
    this.coast.update(time, reduced);
    // The full island grid is larger; dirt has seven visible levels and lot surfaces
    // change only on demolition / construction. Neither needs a per-frame grid scan.
    if (time >= this.nextTerrainCheck) {
      this.terrain.update();
      this.nextTerrainCheck = time + 0.2;
    }
    if (time >= this.nextSurfaceCheck) {
      this.surface.update(this.map.tiles);
      this.nextSurfaceCheck = time + 1 / 15;
    }
    for (let i = 0; i < this.properties.length; i++)
      this.properties[i].update(
        this.map.objectives[i],
        stamp,
        reduced,
        title,
        !game.call || game.call.target === i,
      );
    this.updateTaps();
    this.updateFountain(time, stamp, reduced);
  }

  private updateTaps() {
    let changed = false;
    for (let i = 0; i < this.taps.length; i++) {
      const [service, stopped] = this.taps[i];
      const { x, z, active } = this.map.taps[i];
      if (service.visible === active && stopped.visible !== active) continue;
      service.visible = active;
      stopped.visible = !active;
      changed = true;
      const index = i * 3;
      this.supplies.at(index, x, 0.013, z, 0.96, 0.96, active ? blue : ink);
      this.supplies.at(index + 1, x, 0.016, z, 0.79, 0.79, active ? 0x72aebc : 0xb8a5a0);
      this.supplies.at(index + 2, x, 0.018, z, 0.66, 0.66, active ? 0xb1c3ba : 0xbac7c8);
    }
    if (changed) this.supplies.show(this.taps.length * 3 + 2);
  }

  private updateFountain(time: number, stamp: number, reduced: boolean) {
    if (!this.spray) return;
    const plaza = this.map.objectives[2];
    this.spray.visible = !reduced && !plaza.construction && plaza.hp > 0 && stamp <= 0.31;
    if (!this.spray.visible) return;
    for (let i = 0; i < this.spray.count; i++) {
      const t = (time * 1.3 + i / this.spray.count) % 1;
      const angle = i * 2.4;
      const radius = t * t * 0.88;
      this.pump.position.set(
        plaza.x + Math.cos(angle) * radius,
        0.78 + Math.sin(t * Math.PI) * 0.43 - 0.45 * t,
        plaza.z + Math.sin(angle) * radius,
      );
      this.pump.scale.set(0.039, 0.077 - 0.045 * t, 0.039);
      this.pump.updateMatrix();
      this.spray.setMatrixAt(i, this.pump.matrix);
    }
    this.spray.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.coast.dispose();
    this.scenery.geometry.dispose();
    this.terrain.dispose();
    this.blocks.geometry.dispose();
    this.newBlocks.geometry.dispose();
    for (const property of this.properties) property.dispose();
    for (const pair of this.taps) for (const mesh of pair) mesh.geometry.dispose();
    this.surface.dispose();
    this.supplies.dispose();
    this.shades.dispose();
    this.spray?.dispose();
  }
}
