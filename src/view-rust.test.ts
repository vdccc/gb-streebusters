import { expect, test } from 'bun:test';
import { Game } from './game';
import { districtRadius } from './island';
import type { Point } from './model';
import { RustStains } from './view-rust';
import { cellAt, DEPTH, makeMap, WIDTH } from './world';

const at = { x: 0.83, z: 0.5 };
const source = { x: -3.5, z: 0.5 };
const cell = (game: Game, p: Point) => game.map.tiles[cellAt(p.x, p.z)];
const texture = (rust: RustStains) => rust.mesh.material.uniforms.film.value.image;
const ink = (rust: RustStains, p: Point = at) => {
  const { data, width, height } = texture(rust);
  const x = Math.floor((p.x / WIDTH + 0.5) * width);
  const z = Math.floor((p.z / DEPTH + 0.5) * height);
  return data[z * width + x] as number;
};

function street() {
  const game = new Game();
  game.deployables = [];
  for (const tile of game.map.tiles)
    if (Math.abs(tile.z) < 3 && Math.abs(tile.x) < 6) tile.solid = false;
  const rust = new RustStains();
  return { game, rust };
}

function draw(game: Game, rust: RustStains, dt = 0.1) {
  rust.draw(game, dt);
  game.events.length = 0;
}

test('bot rust persists after loose scrap and never changes dirt or the score', () => {
  const { game, rust } = street();
  const dirt = cell(game, at).dirt;
  game.signal('shutdown', at);
  const score = game.score;
  draw(game, rust);
  expect(rust.mesh.visible).toBe(true);
  const fresh = ink(rust);
  expect(fresh).toBeGreaterThan(220);
  draw(game, rust, 4);
  expect(ink(rust)).toBe(fresh);
  draw(game, rust, 35);
  expect(ink(rust)).toBeLessThan(fresh);
  expect(ink(rust)).toBeGreaterThan(0);
  expect(cell(game, at).dirt).toBe(dirt);
  expect(game.score).toEqual(score);
  draw(game, rust, 3.1);
  expect(rust.mesh.visible).toBe(false);
  expect(ink(rust)).toBe(0);
});

test('nearby shutdowns produce one continuous film instead of layered decals', () => {
  const { game, rust } = street();
  const bridge = { x: 0.18, z: 0.5 };
  game.signal('shutdown', { x: -0.3, z: 0.5 });
  draw(game, rust);
  const first = ink(rust, bridge);
  game.signal('shutdown', { x: 0.64, z: 0.5 });
  draw(game, rust);
  expect(rust.mesh.geometry.getAttribute('patina')).toBeUndefined();
  expect(rust.mesh.geometry.getIndex()!.count).toBe(6);
  expect(ink(rust, bridge)).toBeGreaterThan(first + 18);
  for (let x = -0.3; x <= 0.64; x += 0.125) expect(ink(rust, { x, z: 0.5 })).toBeGreaterThan(42);
});

test('a sparse horde pack joins at normal combat spacing and the join still rinses locally', () => {
  const { game, rust } = street();
  const a = { x: -0.78, z: 0.5 };
  const b = { x: 0.83, z: 0.5 };
  const bridge = { x: 0.02, z: 0.5 };
  for (const p of [a, b]) {
    game.signal('shutdown', p);
    draw(game, rust);
  }
  expect(ink(rust, bridge)).toBeGreaterThan(94);
  for (let x = a.x; x <= b.x; x += 0.125) expect(ink(rust, { x, z: bridge.z })).toBeGreaterThan(72);
  expect(ink(rust, { x: bridge.x, z: bridge.z + 0.24 })).toBeGreaterThan(20);
  draw(game, rust, 0.61);
  for (let i = 0; i < 6; i++) {
    game.events.push({
      kind: 'spray',
      from: { x: bridge.x, z: -1 },
      at: { x: bridge.x, z: 1.5 },
      strength: 1,
      nozzle: 'narrow',
    });
    draw(game, rust);
  }
  draw(game, rust, 1);
  expect(ink(rust, bridge)).toBe(0);
  expect(ink(rust, a)).toBeGreaterThan(180);
  expect(ink(rust, b)).toBeGreaterThan(180);
});

test('older or widely separated kills do not draw ribbons, and links cannot cross a closed cell', () => {
  const { game, rust } = street();
  const a = { x: -0.31, z: 0.5 };
  const b = { x: 1.33, z: 0.5 };
  const bridge = { x: 0.5, z: 0.5 };
  cell(game, bridge).solid = true;
  game.signal('shutdown', a);
  draw(game, rust);
  game.signal('shutdown', b);
  draw(game, rust);
  expect(ink(rust, bridge)).toBe(0);
  cell(game, bridge).solid = false;
  rust.clear();
  game.signal('shutdown', a);
  draw(game, rust);
  draw(game, rust, 37);
  game.signal('shutdown', b);
  draw(game, rust);
  expect(ink(rust, bridge)).toBeLessThan(40);
  rust.clear();
  game.signal('shutdown', a);
  game.signal('shutdown', { x: 2.0, z: 0.5 });
  draw(game, rust);
  expect(ink(rust, { x: 0.85, z: 0.5 })).toBe(0);
});

test('a live spray event gradually cuts a channel without erasing the surrounding film', () => {
  const { game, rust } = street();
  const side = { x: at.x, z: at.z + 0.47 };
  game.signal('shutdown', at);
  game.signal('shutdown', { x: at.x + 0.45, z: at.z + 0.2 });
  draw(game, rust, 1.1);
  const center = ink(rust),
    shoulder = ink(rust, side);
  expect(center).toBeGreaterThan(190);
  expect(shoulder).toBeGreaterThan(24);
  game.player.spraying = true;
  game.player.streamLanes = [{ from: source, at: { x: 1.75, z: at.z }, width: 0.5 }];
  draw(game, rust, 0.8);
  expect(ink(rust)).toBe(center);
  const spray = () =>
    game.events.push({
      kind: 'spray',
      from: source,
      at: { x: 1.75, z: 0.5 },
      strength: 1,
      nozzle: 'narrow',
    });
  spray();
  draw(game, rust);
  expect(ink(rust)).toBeLessThan(center);
  expect(ink(rust)).toBeGreaterThan(60);
  for (let i = 0; i < 7; i++) {
    spray();
    draw(game, rust);
  }
  expect(ink(rust)).toBe(0);
  expect(ink(rust, side)).toBe(shoulder);
  expect(rust.mesh.visible).toBe(true);
});

test('rust reaches the expanded streets but clips at the curved rim inside an open cell', () => {
  const { game, rust } = street();
  for (const district of ['croatia', 'europe', 'canada'] as const) {
    game.map = makeMap(district);
    const west = -districtRadius(district);
    const inside = { x: west + 0.625, z: 0.5 };
    const outside = { x: west + 0.1875, z: 0.5 };
    expect(cell(game, inside)).toBe(cell(game, outside));
    game.signal('shutdown', inside);
    draw(game, rust);
    expect(ink(rust, inside)).toBeGreaterThan(180);
    expect(ink(rust, outside)).toBe(0);
    rust.clear();
  }
});

test('solid tiles clip the film and the edge of a spray lane, while seawater never stains', () => {
  const { game, rust } = street();
  const west = { x: -0.5, z: 0.5 },
    east = { x: 1.5, z: 0.5 };
  cell(game, west).solid = true;
  game.deployables.push({ ...east, kind: 'barrier', hp: 5, capacity: 5 });
  const sea = { x: WIDTH * 0.5 - 0.5, z: DEPTH * 0.5 - 0.5 };
  for (const p of [at, west, east, sea]) game.signal('shutdown', p);
  draw(game, rust, 1);
  expect(ink(rust, west)).toBe(0);
  expect(ink(rust, { x: 1.06, z: 0.5 })).toBe(0);
  expect(ink(rust, sea)).toBe(0);
  const nearWall = { x: 0.94, z: 0.5 };
  const full = ink(rust, nearWall);
  expect(full).toBeGreaterThan(190);
  for (let i = 0; i < 10; i++) {
    game.events.push({
      kind: 'spray',
      from: { x: 4, z: at.z },
      at: { x: 1.36, z: at.z },
      strength: 1,
      nozzle: 'wide',
    });
    draw(game, rust);
  }
  expect(ink(rust, nearWall)).toBe(full);
});

test('a new barrier updates the nearest-sampled terrain mask without erasing side spill', () => {
  const { game, rust } = street();
  const east = { x: 1.5, z: 0.5 };
  game.signal('shutdown', at);
  draw(game, rust);
  const openTiles = rust.mesh.material.uniforms.openTiles.value.image.data;
  const i = cellAt(east.x, east.z);
  expect(openTiles[i]).toBe(255);
  game.deployables.push({ ...east, kind: 'barrier', hp: 5, capacity: 5 });
  draw(game, rust);
  expect(openTiles[i]).toBe(0);
  expect(ink(rust)).toBeGreaterThan(220);
  game.deployables.pop();
  draw(game, rust);
  expect(openTiles[i]).toBe(255);
});

test('repeated shutdowns saturate a fixed-size atlas and clear resets the whole film', () => {
  const { game, rust } = street();
  const data = texture(rust).data;
  for (let i = 0; i < 250; i++) game.signal('shutdown', at);
  draw(game, rust);
  expect(texture(rust).data).toBe(data);
  expect(ink(rust)).toBe(255);
  expect(rust.mesh.visible).toBe(true);
  rust.clear();
  expect(texture(rust).data.every((v: number) => v === 0)).toBe(true);
  expect(rust.mesh.visible).toBe(false);
});
