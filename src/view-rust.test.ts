import { expect, test } from 'bun:test';
import { Game } from './game';
import type { Point } from './model';
import { RustStains } from './view-rust';
import { cellAt, WIDTH } from './world';

const at = { x: 0.83, z: 0.5 };
const source = { x: -3.5, z: 0.5 };
const cell = (game: Game, p: Point) => game.map.tiles[cellAt(p.x, p.z)];
const alpha = (rust: RustStains) => rust.mesh.geometry.getAttribute('patina').getX(0);

function street() {
  const game = new Game();
  game.deployables = [];
  for (const tile of game.map.tiles)
    if (Math.abs(tile.z) < 3 && Math.abs(tile.x) < 6) tile.solid = false;
  const rust = new RustStains();
  return { game, rust };
}

function draw(game: Game, rust: RustStains, dt = 0.08) {
  rust.draw(game, dt);
  game.events.length = 0;
}

test('bot rust persists after loose scrap and never changes dirt or the score', () => {
  const { game, rust } = street();
  const dirt = cell(game, at).dirt;
  game.signal('shutdown', at);
  const score = game.score;
  draw(game, rust);
  expect(rust.mesh.count).toBe(1);
  draw(game, rust, 4);
  expect(rust.mesh.count).toBe(1);
  expect(alpha(rust)).toBe(1);
  draw(game, rust, 35);
  expect(alpha(rust)).toBeLessThan(1);
  expect(alpha(rust)).toBeGreaterThan(0);
  expect(cell(game, at).dirt).toBe(dirt);
  expect(game.score).toEqual(score);
  draw(game, rust, 3.1);
  expect(rust.mesh.visible).toBe(false);
});

test('direct pressure gradually rinses it away; no spray event means no cleanup', () => {
  const { game, rust } = street();
  game.signal('shutdown', at);
  draw(game, rust, 1.1);
  game.player.spraying = true;
  game.player.streamLanes = [{ from: source, at: { x: 1.75, z: at.z }, width: 0.5 }];
  draw(game, rust, 0.8);
  expect(alpha(rust)).toBe(1);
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
  expect(alpha(rust)).toBeLessThan(1);
  expect(alpha(rust)).toBeGreaterThan(0.1);
  for (let i = 0; i < 7; i++) {
    spray();
    draw(game, rust);
  }
  expect(rust.mesh.count).toBe(0);
});

test('walls clip footprint tiles, block rinsing, and prevent marks from spawning in water', () => {
  const { game, rust } = street();
  const west = { x: -0.5, z: 0.5 },
    east = { x: 1.5, z: 0.5 };
  cell(game, west).solid = true;
  game.deployables.push({ ...east, kind: 'barrier', hp: 5, capacity: 5 });
  const sea = { x: WIDTH * 0.5 - 0.5, z: WIDTH * 0.5 - 0.5 };
  for (const p of [at, west, east, sea]) game.signal('shutdown', p);
  draw(game, rust, 1);
  expect(rust.mesh.count).toBe(1);
  const mask = rust.mesh.geometry.getAttribute('patina').getZ(0);
  expect(mask & (1 << 3)).toBe(0); // west of the spill
  expect(mask & (1 << 4)).not.toBe(0); // its own tile
  expect(mask & (1 << 5)).toBe(0); // east of the spill
  for (let i = 0; i < 10; i++) {
    game.events.push({
      kind: 'spray',
      from: { x: 4, z: at.z },
      at: { x: 2, z: at.z },
      strength: 1,
      nozzle: 'wide',
    });
    draw(game, rust);
  }
  expect(alpha(rust)).toBe(1);
});

test('one bounded instanced batch under horde load; clear resets all decals', () => {
  const { game, rust } = street();
  for (let i = 0; i < 250; i++) game.signal('shutdown', at);
  draw(game, rust);
  expect(rust.mesh.count).toBeGreaterThan(25);
  expect(rust.mesh.count).toBe(rust.mesh.instanceMatrix.count);
  rust.clear();
  expect(rust.mesh.count).toBe(0);
  expect(rust.mesh.visible).toBe(false);
});
