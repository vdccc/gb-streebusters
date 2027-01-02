import * as T from 'three';
import type { Building, District, DistrictMap, GameView, Ground, Objective, Point, Tile } from './model';
import { streetWidths, WIDTH } from './world';
import { EXTRA_DISTRICTS } from './progression';
import { MachineryView } from './view-machinery';
import { paintCanyonPads, paintLandmarks, paintWharves } from './view-wharves';
import { outsideTown, rimDistance, rimRadius } from './island';
import { IslandCoast, paintSeamarks } from './view-coast';
import { Canyon } from './view-canyon';
import { atlasBounds, roadChip, SurfaceAtlas, whiteChip } from './view-surface-atlas';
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

const earth = 0x866b69;
const rail = 0x292d44;

function paver(paint: Sculpt, tile: Tile, color: number, district: District) {
  const { x, z } = tile;
  const cell = (district === 'europe' ? 27 : 19) + Math.floor(noise(x, z, 11) * 8);
  paint.tile(x, 0.002, z, shade(color, 0.98 + noise(x, z, 4) * 0.07), atlasBounds(cell));
}

function roadTile(paint: Sculpt, tile: Tile, color: number, district: District) {
  const { x, z, ground } = tile;
  const { lane } = palettes[district];
  const across = Math.abs(z) < streetWidths[district].cross || ground === 'rail';
  paint.tile(
    x,
    -0.005,
    z,
    shade(color, 0.97 + noise(x, z, 4) * 0.055),
    atlasBounds(roadChip(x, z)),
    across,
  );
  const { avenue: avenueWidth, cross: crossWidth } = streetWidths[district];
  const avenue = Math.abs(x) < avenueWidth;
  const crossing = Math.abs(z) < crossWidth;
  if (ground === 'rail') {
    for (const side of [-0.25, 0.25]) {
      paint.box(x, 0.008, z + side, 1, 0.011, 0.075, rail);
      paint.box(x, 0.017, z + side, 1, 0.009, 0.026, 0xb7cddd);
    }
    for (const side of [-0.31, 0.29]) paint.box(x + side, 0.003, z, 0.072, 0.011, 0.78, 0x373349);
  } else if (avenue && !crossing && x === 0.5 && Math.floor(z) % 2 === 0) {
    paint.box(0, 0.006, z, 0.067, 0.009, 0.68, lane);
    if (district === 'canada') paint.box(0.13, 0.006, z, 0.04, 0.009, 0.68, lane);
  } else if (crossing && !avenue && z === -0.5 && Math.floor(x) % 2 === 0) {
    paint.box(x, 0.005, 0, 0.61, 0.009, 0.057, lane);
  }
  if (avenue && Math.abs(z) === crossWidth + 0.5) {
    for (const u of [-0.32, 0, 0.32]) paint.box(x + u, 0.008, z, 0.14, 0.01, 0.54, lane);
  }
  if (district === 'canada' && avenue && !crossing && Math.abs(x) === avenueWidth - 0.5) {
    const width = 0.14 + noise(x, z, 7) * 0.2;
    paint.box(x + Math.sign(x) * 0.28, 0.003, z, width, 0.012, 0.98, palettes.canada.rim);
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
    tree(paint, x + 0.24, z - 0.18, size, district, variety * 30);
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
        snow ? palettes.canada.trim : shade(color, 0.61 + i * 0.09),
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
  for (const x of [-11.7, -4.4, 4.1, 6.8]) {
    tree(paint, x, -11.39, 0.87 + noise(x, -11.39, 3) * 0.53, district, x * 2);
    bollard(paint, x + 0.44, -11.36);
  }
  for (const x of [-5.3, 5.75]) {
    tree(paint, x, 11.2, 0.54 + noise(x, 11.2, 3) * 0.28, district, x * 3);
    bollard(paint, x + 0.56, 11.47);
  }
  if (district === 'europe') streetcar(paint);
}

function harbor(paint: Sculpt) {
  const { roofs, vehicle, trim, glass } = palettes.croatia;
  for (const { angle, c } of [
    { angle: 2.72, c: roofs[0] },
    { angle: -0.35, c: vehicle },
  ]) {
    const r = rimRadius(angle) + 3.5;
    const x = r * Math.cos(angle),
      z = r * Math.sin(angle);
    const deck = -0.41;
    paint.part('bevel', x, deck - 0.11, z, 0.88, 0.27, 2.21, c, Math.PI, 0.05);
    paint.part('bevel', x, deck + 0.029, z, 0.73, 0.073, 1.97, trim);
    paint.box(x, deck + 0.055, z + 0.19, 0.51, 0.05, 0.82, glass);
    paint.box(x, deck + 0.395, z + 0.17, 0.044, 0.7, 0.047, trim);
    paint.part('ridge', x + 0.13, deck + 0.167, z + 0.14, 0.43, 0.52, 0.028, trim, 0, 0, -0.19);
    for (let i = 0; i < 3; i++)
      paint.box(x - 0.29 + i * 0.29, -0.47, z + 1.25, 0.192, 0.02, 0.09 + i * 0.06, trim);
  }
}

function streetcar(paint: Sculpt) {
  const x = 16.8;
  const z = -2.5;
  const { vehicle, sign, shutter, glass, trim } = palettes.europe;
  for (const side of [-0.25, 0.25]) paint.box(x, 0.04, z + side, 3.3, 0.06, 0.048, rail);
  paint.box(x, 0.45, z, 2.65, 0.34, 0.78, vehicle);
  paint.box(x, 0.74, z, 2.49, 0.43, 0.77, trim);
  paint.box(x, 0.97, z, 2.54, 0.12, 0.87, shutter);
  paint.box(x, 0.94, z + 0.44, 1.08, 0.12, 0.035, sign);
  for (let i = -3; i <= 3; i++) {
    paint.box(x + i * 0.33, 0.74, z + 0.391, 0.23, 0.24, 0.034, glass);
    paint.box(x + i * 0.33, 0.57, z + 0.404, 0.22, 0.031, 0.035, sign);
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
    const tone = shade(palettes.canada.trim, 0.88 + i * 0.055);
    paint.part('rock', x + dx, height * 0.37, z + dz, 0.6, height, 0.73, tone, 0, i);
  }
}

function entrance(paint: Sculpt, gate: Point) {
  const side = Math.abs(gate.x) > Math.abs(gate.z);
  const sign = Math.sign(side ? gate.x : gate.z);
  const x = gate.x + (side ? sign * 0.37 : 0);
  const z = gate.z + (side ? 0 : sign * 0.37);
  const width = 4.65;
  const angle = side ? (-sign * Math.PI) / 2 : sign > 0 ? Math.PI : 0;
  const tangentX = side ? 0 : 1;
  const tangentZ = side ? 1 : 0;
  paint.part('box', x, 0.011, z, width, 0.015, 0.32, ink, 0, angle);
  for (let i = -6; i <= 6; i++) {
    const u = x + tangentX * i * 0.35;
    const v = z + tangentZ * i * 0.35;
    paint.part('box', u, 0.022, v, 0.18, 0.005, 0.265, gold, 0, angle + 0.26);
  }
  for (const offset of [-width * 0.53, width * 0.53]) {
    const u = x + tangentX * offset;
    const v = z + tangentZ * offset;
    paint.part('bevel', u, 0.24, v, 0.48, 0.47, 0.54, ink);
    paint.box(u, 0.52, v, 0.24, 0.15, 0.27, 0xc15f46);
    paint.box(u, 0.607, v, 0.27, 0.035, 0.31, gold);
  }
}

function coolcode(paint: Sculpt, { x, z }: Point) {
  paint.part('bevel', x, 0.13, z, 0.86, 0.22, 0.66, ink);
  paint.box(x, 0.5, z, 0.72, 0.72, 0.51, clay);
  paint.box(x, 0.82, z, 0.9, 0.41, 0.57, paper);
  paint.part('bevel', x, 0.86, z + 0.29, 0.8, 0.4, 0.14, ink, -0.5);
  for (const side of [-1, 1]) {
    const eye = x + side * 0.17;
    paint.part('bevel', eye, 0.9, z + 0.36, 0.18, 0.26, 0.05, 0x28ebde, -0.5);
    paint.part('box', eye, 0.92, z + 0.385, 0.12, 0.19, 0.025, 0xf3ffff, -0.5);
  }
  paint.box(x + 0.28, 1.1, z - 0.1, 0.031, 0.22, 0.031, ink);
  paint.part('ball', x + 0.28, 1.25, z - 0.1, 0.105, 0.105, 0.105, clay);
  paint.box(x, 0.48, z + 0.273, 0.45, 0.12, 0.039, paper);
  paint.box(x + 0.063, 0.48, z + 0.3, 0.21, 0.024, 0.018, clay);
}

function scars(paint: Sculpt, objective: Building) {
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

const markerQuad = new T.PlaneGeometry(0.9, 0.9);
const perimeter = 4 * (44 + 30 * Math.SQRT2);

export function propertyDial(index: number, hp: number, integrity: boolean) {
  const lost = hp <= 0;
  return {
    label: lost ? '×' : String(index + 1),
    edge: hp > 0.55 ? '#ffda84' : hp > 0.25 ? '#ffbb52' : '#ff7187',
    length: integrity && !lost ? perimeter * hp : 0,
  };
}

function placard() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const marker = new T.Mesh(markerQuad, material);
  marker.renderOrder = 8;
  return marker;
}

function paintDial(map: T.CanvasTexture, index: number, hp: number, integrity: boolean) {
  const dial = propertyDial(index, hp, integrity);
  const ctx = map.image.getContext('2d') as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 128, 128);
  ctx.beginPath();
  ctx.moveTo(64, 12);
  ctx.lineTo(86, 12);
  ctx.lineTo(116, 42);
  ctx.lineTo(116, 86);
  ctx.lineTo(86, 116);
  ctx.lineTo(42, 116);
  ctx.lineTo(12, 86);
  ctx.lineTo(12, 42);
  ctx.lineTo(42, 12);
  ctx.closePath();

  ctx.fillStyle = ctx.strokeStyle = '#060e19';
  ctx.lineWidth = 20;
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#344e68';
  ctx.stroke();
  if (dial.length) {
    ctx.strokeStyle = dial.edge;
    ctx.setLineDash([dial.length, perimeter]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = 'bold 80px Bahnschrift, system-ui, sans-serif';
  ctx.fillStyle = hp <= 0 ? dial.edge : '#f3f9ff';
  ctx.fillText(dial.label, 64, 68);
  map.needsUpdate = true;
}

class Property {
  readonly group = new T.Group();
  private readonly original: SculptMesh;
  private readonly closed: SculptMesh;
  private readonly site: SculptMesh;
  private readonly towers: SculptMesh;
  private readonly marker = placard();
  private health = NaN;
  private integrity = false;

  constructor(
    lot: Objective,
    private readonly index: number,
    district: District,
    facing: T.Quaternion,
  ) {
    const square = index === 2 && !EXTRA_DISTRICTS.some((id) => id === district);
    this.original = sculpt((paint) => {
      if (square) plaza(paint, lot, district);
      else house(paint, lot, district, true);
    });
    this.closed = sculpt((paint) => scars(paint, lot));
    this.site = sculpt((paint) => worksite(paint, lot));
    this.towers = sculpt((paint) => condo(paint, lot, index, district));
    this.marker.quaternion.copy(facing);
    position(this.marker, lot, square ? 1.65 : 3.16);
    this.group.add(this.original, this.closed, this.site, this.towers, this.marker);
  }

  update(lot: Objective, stamp: number, reduced: boolean, integrity: boolean, showMarker: boolean) {
    const progress = smooth(0.31, 0.72, stamp);
    const active = lot.hp > 0;
    const rising = progress > 0;
    this.original.visible = active && !lot.construction && !rising;
    this.closed.visible = !active && !lot.construction && !rising;
    this.site.visible = Boolean(lot.construction) && !rising;
    this.towers.visible = rising;
    this.towers.scale.y = reduced ? 1 : 0.16 + progress * 0.84;
    this.marker.visible = !rising && showMarker;
    if (!this.marker.visible) return;
    const hp = T.MathUtils.clamp(lot.hp / lot.capacity, 0, 1);
    if (this.health !== hp || this.integrity !== integrity) {
      this.health = hp;
      this.integrity = integrity;
      paintDial(this.marker.material.map as T.CanvasTexture, this.index, hp, integrity);
    }
    this.marker.material.color.setHex(lot.construction && active ? 0xffcd86 : 0xffffff);
  }

  dispose() {
    this.original.geometry.dispose();
    this.closed.geometry.dispose();
    this.site.geometry.dispose();
    this.towers.geometry.dispose();
    this.marker.material.map?.dispose();
    this.marker.material.dispose();
  }
}

const pavement: Record<Ground, (p: Sculpt, tile: Tile, district: District) => void> = {
  road: (p, tile, district) => roadTile(p, tile, palettes[district].road, district),
  rail: (p, tile, district) => roadTile(p, tile, palettes[district].road, district),
  paving: (p, tile, district) => paver(p, tile, palettes[district].stone, district),
  garden: (p, tile, district) => garden(p, tile, palettes[district].green, district),
  construction: trench,
};

function environment(map: DistrictMap) {
  return sculpt((paint) => {
    if (map.objectives.length < 3) return;
    if (map.surrounding === 'island') {
      paintSeamarks(paint, map);
      paintWharves(paint, map);
      if (map.district === 'croatia') harbor(paint);
    } else {
      paintCanyonPads(paint, map);
    }
    if (!EXTRA_DISTRICTS.some((id) => id === map.district)) {
      if (map.district !== 'canada') paintLandmarks(paint, map);
      frame(paint, map.district);
    }
    for (const gate of map.gates) {
      if (map.berths.some(({ apron }) => gate === apron)) continue;
      entrance(paint, gate);
    }
    coolcode(paint, map.helper);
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
        // Both surrounds cover the perimeter ring. Only overlap its innermost
        // edge by a tile diagonal to keep the curve seamless.
        if (rimDistance(tile, district) < 3.45) continue;
        if (tile.ground !== 'garden') {
          pavement[tile.ground](paint, tile, district);
          continue;
        }
        // The park belt has the same ground as the core with sparser furniture.
        const rough = noise(tile.x, tile.z, 67);
        const hue = palettes[district].green;
        const cell = district === 'canada' ? 43 : 35;
        paint.tile(
          tile.x,
          -0.003,
          tile.z,
          shade(hue, 0.97 + rough * 0.055),
          atlasBounds(cell + Math.floor(rough * 8)),
        );
        if (tile.reserved || tile.landingFile) continue;
        if (rough > 0.976) {
          tree(paint, tile.x, tile.z, 0.41 + noise(tile.x, tile.z, 7) * 0.33, district, rough * 20);
        } else if (rough < 0.065) {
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

/** Survey paint shows which ground actually changed ownership. Dirt stays in
 * the simulation; only bot shutdowns can paint a stain onto the road. */
export class ClaimBoundaries {
  private readonly edges: GroundBatch;
  private readonly claimed: Uint8Array;

  constructor(size: number) {
    // At most one stroke per shared grid edge, plus the outer frame.
    this.edges = new GroundBatch(size * 2 + WIDTH + Math.ceil(size / WIDTH), 0.86, 4);
    this.edges.mesh.name = 'claimed-ground-boundaries';
    this.claimed = new Uint8Array(size);
  }

  get mesh() {
    return this.edges.mesh;
  }

  update(tiles: readonly Tile[]) {
    let changed = false;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      let claimed = 0;
      if (tile.claimed && !tile.solid) {
        claimed = tile.ground === 'garden' || tile.ground === 'paving' ? 2 : 1;
      }
      changed ||= this.claimed[i] !== claimed;
      this.claimed[i] = claimed;
    }
    if (!changed) return;

    let count = 0;
    for (let i = 0; i < tiles.length; i++) {
      if (!this.claimed[i]) continue;
      const { x, z } = tiles[i];
      const paint = this.claimed[i] === 2 ? 0x58299f : 0xd8a2f1;
      const col = i % WIDTH;
      // Do not fill the interior with repeated stripes: draw only the exposed
      // outline of each connected claim and keep the original pavement visible.
      if (!col || !this.claimed[i - 1]) this.edges.at(count++, x - 0.46, 0.036, z, 0.072, 1, paint);
      if (col === WIDTH - 1 || !this.claimed[i + 1])
        this.edges.at(count++, x + 0.46, 0.036, z, 0.072, 1, paint);
      if (!this.claimed[i - WIDTH]) this.edges.at(count++, x, 0.036, z - 0.46, 1, 0.072, paint);
      if (!this.claimed[i + WIDTH]) this.edges.at(count++, x, 0.036, z + 0.46, 1, 0.072, paint);
    }
    this.edges.show(count);
  }

  dispose() {
    this.edges.dispose();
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

  const lots = [...backdropBuildings(map), ...map.objectives];
  const shadows = new GroundBatch(lots.length, 0.32);
  shadows.mesh.material.map = shadowTexture;
  for (let i = 0; i < lots.length; i++) {
    const { x, z, w, d } = lots[i];
    shadows.at(i, x + 0.62, 0.006, z - 0.47, w * 1.96 + 0.61, d * 1.88 + 0.52, ink);
  }
  shadows.show(lots.length);
  return shadows;
}

function backdropBuildings(map: DistrictMap) {
  if (map.objectives.length >= 3) return map.buildings;
  return map.buildings.filter((b) => !map.objectives.some((o) => o.x === b.x && o.z === b.z));
}

function practiceWall(paint: Sculpt, { x, z }: Building) {
  paint.box(x, 0.39, z, 1, 0.78, 1, ink);
  paint.box(x, 0.83, z, 0.98, 0.12, 0.98, 0xa2aebb);
  for (const offset of [-0.31, 0, 0.31]) {
    paint.part('box', x + offset, 0.91, z, 0.13, 0.04, 0.84, gold, 0, 0.24);
  }
}

const fountainSpray = new T.OctahedronGeometry(1);
const fountainLight = new T.MeshBasicMaterial({ color: water });

export class DistrictScene {
  readonly group = new T.Group();
  private readonly scenery: SculptMesh;
  private readonly surround: IslandCoast | Canyon;
  private nextTerrainCheck = 0;
  private nextClaimCheck = 0;
  private readonly terrain: Terrain;
  private readonly blocks: SculptMesh;
  private ruins?: SculptMesh;
  private readonly newBlocks: SculptMesh;
  private readonly properties: Property[];
  private readonly spray?: T.InstancedMesh<T.OctahedronGeometry, T.MeshBasicMaterial>;
  private readonly pump = new T.Object3D();
  private readonly shades: GroundBatch;
  private readonly taps: SculptMesh[][];
  private readonly supplies: GroundBatch;
  private readonly claims: ClaimBoundaries;
  private readonly machinery?: MachineryView;

  constructor(
    readonly map: DistrictMap,
    labelFacing: T.Quaternion,
  ) {
    for (const id of EXTRA_DISTRICTS) {
      if (id !== map.district) continue;
      this.machinery = new MachineryView(id);
      this.group.add(this.machinery.group);
    }
    this.surround =
      map.surrounding === 'island' ? new IslandCoast(map.district) : new Canyon(map.district);
    this.scenery = environment(map);
    this.terrain = new Terrain(map);
    const snow = map.district === 'canada';
    const buildings = backdropBuildings(map);
    this.blocks = sculpt((paint) => {
      if (snow) paintLandmarks(paint, map);
      buildings.forEach((lot, index) => {
        if (lot.w === 1 && lot.d === 1) practiceWall(paint, lot);
        else if (snow && lot.style !== 1 && lot.d > 1) condo(paint, lot, index, map.district);
        else house(paint, lot, map.district);
      });
    });
    this.newBlocks = sculpt((paint) => {
      if (snow) paintLandmarks(paint, map);
      buildings.forEach((lot, index) => condo(paint, lot, index, map.district));
    });
    this.properties = map.objectives.map((lot, i) => new Property(lot, i, map.district, labelFacing));
    this.taps = map.taps.map((at) => [
      sculpt((p) => tap(p, at)),
      sculpt((p) => tap(p, at, snow ? 'frozen' : 'closed')),
    ]);
    this.claims = new ClaimBoundaries(map.tiles.length);
    this.shades = lotShadows(map);
    if (map.district === 'croatia' && map.objectives[2]) {
      this.spray = new T.InstancedMesh(fountainSpray, fountainLight, 6);
      this.spray.frustumCulled = false;
      this.spray.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.group.add(this.spray);
    }
    this.supplies = new GroundBatch(map.taps.length * 3 + 2, 1, 1);
    this.group.add(
      this.scenery,
      this.surround.group,
      this.terrain.group,
      this.blocks,
      this.newBlocks,
      this.claims.mesh,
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

  update(game: GameView, time: number, reduced: boolean, effects: number) {
    const { stamp } = game;
    this.machinery?.draw(game, reduced);
    const progress = smooth(0.42, 0.83, stamp);
    this.blocks.visible = !this.map.demolished && progress === 0;
    this.newBlocks.visible = !this.map.demolished && progress > 0;
    this.newBlocks.scale.y = reduced ? 1 : 0.4 + progress * 0.6;
    this.surround.update(time, reduced, effects);
    // Sample washed routes with construction, not with the longer-lived splash film.
    if (time >= this.nextTerrainCheck) {
      this.terrain.update();
      this.nextTerrainCheck = time + 0.2;
    }
    if (time >= this.nextClaimCheck) {
      this.claims.update(this.map.tiles);
      this.nextClaimCheck = time + 1 / 15;
    }
    for (let i = 0; i < this.properties.length; i++)
      this.properties[i].update(
        this.map.objectives[i],
        stamp,
        reduced,
        !game.call || game.call.target === i,
        !this.map.demolished && !game.yokai,
      );
    if (!this.map.demolished) this.updateTaps();
    else if (!this.ruins) {
      this.ruins = sculpt((paint) => {
        for (const lot of this.map.buildings) scars(paint, lot);
        for (const tap of this.map.taps) {
          paint.box(tap.x, 0.065, tap.z, 0.78, 0.13, 0.77, ink);
          paint.part('bevel', tap.x, 0.24, tap.z, 0.42, 0.48, 0.4, rust, 1.17, 0.4);
        }
      });
      this.group.add(this.ruins);
      this.shades.mesh.visible = this.supplies.mesh.visible = false;
      for (const pair of this.taps) for (const mesh of pair) mesh.visible = false;
    }
    this.updateFountain(time, stamp, reduced, effects);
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
      this.supplies.at(index + 1, x, 0.016, z, 0.79, 0.79, active ? 0x57b0f2 : 0x718497);
      this.supplies.at(index + 2, x, 0.018, z, 0.66, 0.66, active ? 0xd0f5ff : 0xadbdca);
    }
    if (changed) this.supplies.show(this.taps.length * 3 + 2);
  }

  private updateFountain(time: number, stamp: number, reduced: boolean, effects: number) {
    if (!this.spray) return;
    const plaza = this.map.objectives[2];
    this.spray.visible = !reduced && !plaza.construction && plaza.hp > 0 && stamp <= 0.31;
    if (!this.spray.visible) return;
    this.spray.count = Math.ceil(this.spray.instanceMatrix.count * effects);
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
    this.machinery?.dispose();
    this.surround.dispose();
    this.scenery.geometry.dispose();
    this.terrain.dispose();
    this.blocks.geometry.dispose();
    this.ruins?.geometry.dispose();
    this.newBlocks.geometry.dispose();
    for (const property of this.properties) property.dispose();
    for (const pair of this.taps) for (const mesh of pair) mesh.geometry.dispose();
    this.claims.dispose();
    this.supplies.dispose();
    this.shades.dispose();
    this.spray?.dispose();
  }
}
