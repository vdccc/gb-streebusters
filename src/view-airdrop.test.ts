import { expect, test } from 'bun:test';
import { InstancedMesh, Matrix4 } from 'three';
import { AirDropView } from './view-airdrop';
import type { AirDrop, GameEvent } from './model';

const at = { x: 1, z: 2 };
const sites = Array.from({ length: 5 }, (_, i) => ({
  x: 1 + Math.cos((i * 2 * Math.PI) / 5),
  z: 2 + Math.sin((i * 2 * Math.PI) / 5),
}));
const drop: AirDrop = { id: 1, ...at, duration: 1.65, remaining: 1.65, sites };
const land: GameEvent[] = [{ kind: 'airdrop', at }];
const mesh = (v: AirDropView, n: string) => v.group.getObjectByName(n) as InstancedMesh;
function height(m: InstancedMesh) {
  const a = new Matrix4();
  m.getMatrixAt(0, a);
  return a.elements[13];
}
test('locked landing sites carry five distinct descending couriers; marker survives motion opt-out', () => {
  const v = new AirDropView();
  v.draw([drop], [], 0.016, false, 1);
  const hull = mesh(v, 'falling-couriers');
  expect(hull.count).toBe(5);
  const start = height(hull);
  for (let i = 0; i < 5; i++) {
    const m = new Matrix4();
    hull.getMatrixAt(i, m);
    expect(m.elements[12]).toBeCloseTo(sites[i].x);
    expect(m.elements[14]).toBeCloseTo(sites[i].z);
  }
  v.draw([{ ...drop, remaining: 0.1 }], [], 0.016, false, 1);
  expect(height(hull)).toBeLessThan(start * 0.25);
  v.draw([drop], [], 0.016, true, 0.3);
  expect(hull.count).toBe(0);
  expect(mesh(v, 'warning').count).toBe(1);
  v.draw([], land, 0.016, true, 0.3);
  expect(mesh(v, 'warning').count).toBe(0);
  expect(mesh(v, 'cracks').count).toBe(1);
  expect(mesh(v, 'rubble').count).toBe(0);
  expect(mesh(v, 'shock-ring').count).toBe(0);
});

test('landing throws rubble up, then back up on first bounce, leaving a temporary crack', () => {
  const v = new AirDropView();
  v.draw([], land, 0.016, false, 1);
  const rocks = mesh(v, 'rubble');
  expect(rocks.count).toBeGreaterThan(20);
  expect(mesh(v, 'dust').count).toBeGreaterThan(5);
  let prev = height(rocks),
    falling = false,
    bounced = false;
  for (let i = 0; i < 110; i++) {
    v.draw([], [], 1 / 60, false, 1);
    const y = height(rocks);
    if (y < prev - 0.001) falling = true;
    if (falling && y > prev + 0.015) bounced = true;
    prev = y;
  }
  expect(bounced).toBe(true);
  for (let i = 0; i < 35; i++) v.draw([], [], 1 / 60, false, 1);
  expect(rocks.count).toBe(0);
  expect(mesh(v, 'dust').count).toBe(0);
  expect(mesh(v, 'cracks').count).toBe(1);
  v.draw([], [], 6.1, false, 1);
  expect(v.group.visible).toBe(false);
});

test('visual budgets scale down and remain bounded during repeated simultaneous landings', () => {
  const high = new AirDropView(),
    low = new AirDropView();
  low.draw([], land, 0.016, false, 0.3);
  high.draw([], land, 0.016, false, 1);
  for (const key of ['dust', 'rubble']) expect(mesh(low, key).count).toBeLessThan(mesh(high, key).count);
  for (let i = 0; i < 24; i++) high.draw([drop, drop], land, 0.016, false, 1);
  for (const m of high.group.children as InstancedMesh[])
    expect(m.count).toBeLessThanOrEqual(m.instanceMatrix.count);
  high.clear();
  expect(high.group.visible).toBe(false);
});
