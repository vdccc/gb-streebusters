import { expect, test } from 'bun:test';
import { Color, Matrix4, Vector3 } from 'three';
import { Game } from './game';
import { ClaimBoundaries } from './view-streets';
import { cellAt } from './world';

test('dirt and pavement wetness do not paint decorative marks', () => {
  const { map } = new Game();
  const claims = new ClaimBoundaries(map.tiles.length);
  for (const tile of map.tiles) {
    tile.dirt = tile.ground === 'road' ? 0.45 : 1;
    tile.wet = 0.84;
  }
  claims.update(map.tiles);
  expect(claims.mesh.count).toBe(0);
  expect(claims.mesh.material.map).toBeNull();
  expect(map.tiles[cellAt(0.5, 5.5)].dirt).toBeGreaterThan(0);
  claims.dispose();
});

test('adjacent claimed cells share a clean purple boundary without an interior line', () => {
  const { map } = new Game();
  const claims = new ClaimBoundaries(map.tiles.length);
  const x = 0.5,
    z = 5.5;
  const a = map.tiles[cellAt(x, z)],
    b = map.tiles[cellAt(x + 1, z)];
  a.claimed = b.claimed = true;
  claims.update(map.tiles);
  expect(claims.mesh.count).toBe(6);
  const matrix = new Matrix4();
  const position = new Vector3();
  const color = new Color();
  for (let i = 0; i < claims.mesh.count; i++) {
    claims.mesh.getMatrixAt(i, matrix);
    position.setFromMatrixPosition(matrix);
    const interior = Math.abs(position.x - (x + 0.5)) < 0.1 && Math.abs(position.z - z) < 0.1;
    expect(interior).toBe(false);
    claims.mesh.getColorAt(i, color);
    expect(color.b).toBeGreaterThan(color.r);
    expect(color.r).toBeGreaterThan(color.g);
  }

  b.solid = true;
  claims.update(map.tiles);
  expect(claims.mesh.count).toBe(4);
  a.claimed = false;
  claims.update(map.tiles);
  expect(claims.mesh.count).toBe(0);
  claims.dispose();
});

test('dirt and rinse changes never trigger a claim batch upload', () => {
  const { map } = new Game();
  const claims = new ClaimBoundaries(map.tiles.length);
  const tile = map.tiles[cellAt(0.5, 5.5)];
  tile.claimed = true;
  claims.update(map.tiles);
  const revision = claims.mesh.instanceMatrix.version;
  for (let i = 0; i <= 10; i++) {
    tile.dirt = i * 0.1;
    tile.wet = 1 - tile.dirt;
    claims.update(map.tiles);
  }
  expect(claims.mesh.instanceMatrix.version).toBe(revision);
  claims.dispose();
});
