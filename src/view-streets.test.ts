import { expect, test } from 'bun:test';
import { Color, Matrix4, OrthographicCamera, Raycaster, Vector3 } from 'three';
import { Game } from './game';
import { districtRadius } from './island';
import { CAMERA_Y, CAMERA_Z, overviewHalfWidth } from './island-camera';
import { sculpt } from './view-craft';
import { ClaimBoundaries, propertyDial } from './view-streets';
import { paintCanyonPads, paintWharves } from './view-wharves';
import { cellAt, makeMap } from './world';

test('property perimeter unwinds continuously through amber and red before loss', () => {
  const full = propertyDial(2, 1, true);
  const amber = propertyDial(2, 0.55, true);
  const red = propertyDial(2, 0.25, true);
  expect(full.label).toBe('3');
  expect(full.edge).toBe('#ffda84');
  expect(amber.edge).toBe('#ffbb52');
  expect(red.edge).toBe('#ff7187');
  expect(amber.length).toBeCloseTo(full.length * 0.55);
  expect(red.length).toBeCloseTo(full.length / 4);
  expect(propertyDial(2, 0, true)).toEqual({ label: '×', length: 0, edge: red.edge });
  expect(propertyDial(2, 1, false)).toMatchObject({ label: '3', length: 0 });
});

test('dirt and pavement wetness do not paint claim boundaries', () => {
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

for (const surrounding of ['island', 'canyon'] as const) {
  test(`all three files meet a level ${surrounding} landing at every bearing`, () => {
    const probe = new Raycaster();
    probe.ray.direction.set(0, -1, 0);
    const paintLanding = surrounding === 'island' ? paintWharves : paintCanyonPads;
    for (const district of ['croatia', 'europe', 'canada'] as const) {
      const map = makeMap(district, surrounding);
      const pads = sculpt((paint) => paintLanding(paint, map));
      for (const { files } of map.berths) {
        for (const [first] of files) {
          probe.ray.origin.set(first.x, 1, first.z);
          const [deck] = probe.intersectObject(pads);
          expect(deck.point.y).toBeGreaterThan(0);
          expect(deck.point.y).toBeLessThan(0.03);
        }
      }
      pads.geometry.dispose();
    }
  });
}

test('centered overview fits incoming ships and keeps apron marks clear of the gauge', () => {
  const camera = new OrthographicCamera();
  camera.position.set(0, CAMERA_Y, CAMERA_Z);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const at = new Vector3();
  for (const district of ['croatia', 'europe', 'canada'] as const) {
    const { berths } = makeMap(district);
    for (const aspect of [390 / 844, 1, 1440 / 900, 844 / 390]) {
      camera.right = overviewHalfWidth(districtRadius(district), aspect);
      camera.left = -camera.right;
      camera.top = camera.right / aspect;
      camera.bottom = -camera.top;
      camera.updateProjectionMatrix();
      for (const { apron, lip, outward } of berths) {
        at.set(apron.x, 0, apron.z).project(camera);
        expect(Math.abs(at.y)).toBeLessThan(0.42);
        at.set(lip.x + outward.x * 16.5, 2.4, lip.z + outward.z * 16.5).project(camera);
        expect(Math.abs(at.x)).toBeLessThan(1);
        expect(Math.abs(at.y)).toBeLessThan(1);
        expect(Math.abs(at.z)).toBeLessThan(1);
      }
    }
  }
});
