import { expect, test } from 'bun:test';
import { Matrix4 } from 'three';
import type { GameEvent } from './model';
import { WreckEffects } from './view-wreck';

const shutdown: GameEvent = { kind: 'shutdown', at: { x: 1, z: 2 } };
const ram: GameEvent = { kind: 'ram', at: { x: 1, z: 2 }, from: { x: 0, z: 2 }, strength: 1 };
function kinds(v: WreckEffects) {
  const attr = v.mesh.geometry.getAttribute('wreckFx');
  return Array.from({ length: v.mesh.count }, (_, i) => attr.getX(i));
}

test('shutdown flashes once, keeps hot sparks and puff for longer, and then clears', () => {
  const v = new WreckEffects();
  v.draw([shutdown], 0.02, false, 1);
  expect(kinds(v).filter((k) => k === 0).length).toBeGreaterThan(10);
  expect(kinds(v).filter((k) => k === 1)).toHaveLength(1);
  expect(kinds(v)).toContain(2);
  v.draw([], 0.15, false, 1);
  expect(kinds(v)).not.toContain(1);
  expect(kinds(v)).toContain(0);
  expect(kinds(v)).toContain(2);
  v.draw([], 0.7, false, 1);
  expect(v.mesh.count).toBe(0);
  expect(v.mesh.visible).toBe(false);
});

test('ram contact throws a directional shower through the robot', () => {
  const v = new WreckEffects();
  v.draw([ram], 0.043, false, 1);
  const m = new Matrix4();
  const types = kinds(v);
  for (let i = 0; i < types.length; i++)
    if (types[i] === 0) {
      v.mesh.getMatrixAt(i, m);
      expect(m.elements[12]).toBeGreaterThan(ram.at.x);
    }
  expect(types.filter((k) => k === 0)).toHaveLength(18);
});

test('performance cuts horde counts and reduced motion clears hot effects', () => {
  const high = new WreckEffects(),
    low = new WreckEffects();
  const horde = Array.from({ length: 200 }, () => shutdown);
  for (let i = 0; i < 25; i++) {
    high.draw(horde, 0.016, false, 1);
    low.draw(horde, 0.016, false, 0.3);
  }
  expect(low.mesh.count).toBeLessThan(high.mesh.count);
  expect(high.mesh.count).toBeLessThanOrEqual(high.mesh.instanceMatrix.count);
  low.draw([shutdown], 0.02, true, 0.3);
  expect(kinds(low)).toEqual([2]);
  const m = new Matrix4();
  low.mesh.getMatrixAt(0, m);
  const origin = m.elements.slice(12, 15);
  low.draw([], 0.14, true, 0.3);
  low.mesh.getMatrixAt(0, m);
  expect(m.elements.slice(12, 15)).toEqual(origin);
  low.clear();
  expect(low.mesh.count).toBe(0);
});
