import { expect, test } from 'bun:test';
import { Sculpt } from './view-craft';
import { atlasBounds, roadChip } from './view-surface-atlas';

test('road wear is position-stable and includes both utility covers and repairs', () => {
  const tiles = Array.from({ length: 720 }, (_, i) => [(i % 30) - 14.5, Math.floor(i / 30) - 11.5]);
  const cells = tiles.map(([x, z]) => roadChip(x, z));
  expect(tiles.map(([x, z]) => roadChip(x, z))).toEqual(cells);
  expect(new Set(cells).size).toBe(18);
  expect(Math.min(...cells)).toBe(1);
  expect(Math.max(...cells)).toBe(18);
  const [u, v, U, V] = atlasBounds(cells[0]);
  expect(U - u).toBe(V - v);
  expect(U - u).toBeLessThan(1 / 8);
});

test('indexed paving uses two upward-facing triangles, with UVs for nearby markings too', () => {
  const paint = new Sculpt(undefined, [0.06, 0.94]);
  paint.tile(2, 0, -1, 0x555555, atlasBounds(2));
  paint.box(2, 0.01, -1, 0.2, 0.01, 0.1, 0xffffff);
  const geometry = paint.mesh().geometry;
  const position = geometry.getAttribute('position');
  expect(position.count).toBe(4 + 24);
  expect(geometry.index!.count).toBe(6 + 36);
  expect(geometry.getAttribute('uv').count).toBe(position.count);
  expect(geometry.getAttribute('normal').count).toBe(position.count);
  const idx = geometry.index!;
  const a = idx.getX(0),
    b = idx.getX(1),
    c = idx.getX(2);
  const normalY =
    (position.getZ(b) - position.getZ(a)) * (position.getX(c) - position.getX(a)) -
    (position.getX(b) - position.getX(a)) * (position.getZ(c) - position.getZ(a));
  expect(normalY).toBeGreaterThan(0);
  geometry.dispose();
});
