import { expect, test } from 'bun:test';
import { Matrix4 } from 'three';
import { EnemyScrap } from './enemy-scrap';
import type { Enemy, GameEvent } from './model';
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

test('a crossfire hit sparks without a shutdown flash or delayed sparks after reduced motion', () => {
  const fx = new WreckEffects();
  const clack: GameEvent = { kind: 'clack', at: { x: 2, z: 1 } };
  fx.draw([clack], 0.02, false, 1);
  expect(kinds(fx)).toEqual([0, 0, 0, 0]);
  fx.draw([], 0.16, false, 1);
  expect(fx.mesh.visible).toBe(false);
  fx.draw([clack], 0.02, true, 1);
  fx.draw([shutdown], 0.02, false, 1);
  const ordinary = new WreckEffects();
  ordinary.draw([shutdown], 0.02, false, 1);
  expect(kinds(fx)).toEqual(kinds(ordinary));
});

test('a body check leaves one stationary directional skid, even with reduced effects', () => {
  const skid: GameEvent = { kind: 'skid', at: { x: 2, z: 1 }, from: { x: 2, z: 3 } };
  for (const reduced of [false, true]) {
    const fx = new WreckEffects();
    fx.draw([ram, ram, ram, skid], 0.02, reduced, 0.3);
    const types = kinds(fx);
    expect(types.filter((k) => k === 6)).toHaveLength(1);
    const m = new Matrix4();
    fx.mesh.getMatrixAt(types.indexOf(6), m);
    expect(m.elements[2]).toBeLessThan(0);
    expect(m.elements[12]).toBeCloseTo(skid.at.x);
    expect(m.elements[14]).toBeGreaterThan(skid.at.z);
    const pose = m.clone();
    fx.draw([], 0.1, reduced, 0.3);
    fx.mesh.getMatrixAt(kinds(fx).indexOf(6), m);
    expect(m.equals(pose)).toBe(true);
    fx.draw([], 0.14, reduced, 0.3);
    expect(kinds(fx)).not.toContain(6);
  }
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

test('each direct chain milestone raises the shower, then adds local arcs and a core explosion', () => {
  for (const contact of [ram, shutdown]) {
    let sparks = 0;
    for (const streak of [0, 3, 10, 20]) {
      const fx = new WreckEffects();
      fx.draw([{ ...contact, streak }], 0.02, false, 1);
      const all = kinds(fx);
      const shower = all.filter((k) => k === 0).length;
      expect(shower).toBeGreaterThan(sparks);
      sparks = shower;
      expect(all.includes(3)).toBe(streak >= 10);
      expect(all.includes(4)).toBe(streak >= 20);
      fx.draw([], 0.8, false, 1);
      expect(fx.mesh.visible).toBe(false);
    }
  }
});

test('nearby wrecks arc to one another; a lethal ram has exactly one directional burst', () => {
  const fx = new WreckEffects();
  fx.draw(
    [
      { ...ram, lethalRam: true },
      { ...shutdown, from: ram.from, streak: 20 },
    ],
    0.02,
    false,
    1,
  );
  expect(kinds(fx).filter((type) => type === 1)).toHaveLength(1);
  const m = new Matrix4();
  for (const [i, type] of kinds(fx).entries()) {
    if (type !== 0) continue;
    fx.mesh.getMatrixAt(i, m);
    expect(m.elements[12]).toBeGreaterThan(ram.at.x);
  }
  fx.draw([{ ...shutdown, at: { x: 3, z: 2 }, streak: 21 }], 0.02, false, 1);
  const connected = kinds(fx).some((type, i) => {
    if (type !== 3) return false;
    fx.mesh.getMatrixAt(i, m);
    return Math.abs(m.elements[12] - 2) < 0.001 && Math.abs(m.elements[14] - 2) < 0.001;
  });
  expect(connected).toBe(true);
});

test('dense streaks favor the newest kill, stay pooled and never bypass reduced flashes', () => {
  const fx = new WreckEffects();
  const events = Array.from({ length: 192 }, (_, i) => ({ ...shutdown, streak: i + 1 }));
  for (let i = 0; i < 20; i++) {
    fx.draw(events, 0.016, false, 0.3);
    expect(kinds(fx)).toContain(4);
    expect(fx.mesh.count).toBeLessThanOrEqual(fx.mesh.instanceMatrix.count);
  }
  fx.draw(events, 0.016, true, 1);
  expect(kinds(fx).every((type) => type === 2)).toBe(true);
});

test('high-streak glow stays on real bouncing metal and survives the first flash', () => {
  const scrap = new EnemyScrap();
  const part = { id: 8, kind: 'clerk', x: 3, z: 4, facing: 0, livery: 14 } as Enemy;
  const fx = new WreckEffects();
  scrap.shatter(part, 9);
  fx.draw([], 0.016, false, 1, scrap.parts);
  expect(kinds(fx)).not.toContain(5);
  scrap.shatter(part, 20);
  fx.draw([{ ...shutdown, streak: 20 }], 0.02, false, 1, scrap.parts);
  expect(kinds(fx).filter((k) => k === 3)).toHaveLength(5);
  expect(kinds(fx).filter((k) => k === 5)).toHaveLength(6);
  for (let i = 0; i < 40; i++) scrap.step(1 / 60);
  fx.draw([], 0.67, false, 1, scrap.parts);
  const i = kinds(fx).lastIndexOf(5);
  expect(i).toBeGreaterThanOrEqual(0);
  expect(kinds(fx)).not.toContain(3);
  const matrix = new Matrix4();
  fx.mesh.getMatrixAt(i, matrix);
  const last = scrap.parts.find((p) => p.heat === 2)!;
  expect(matrix.elements[12]).toBeCloseTo(last.x);
  expect(matrix.elements[14]).toBeCloseTo(last.z);
  fx.draw([], 0.016, true, 1, scrap.parts);
  expect(kinds(fx)).not.toContain(5);
  for (let n = 0; n < 45; n++) scrap.step(1 / 60);
  fx.draw([], 0.016, false, 1, scrap.parts);
  expect(kinds(fx)).not.toContain(5);
});

test('spent scrap slots do not retain heat from old chains', () => {
  const scrap = new EnemyScrap();
  const part = { id: 2, kind: 'clerk', x: 3, z: 4, facing: 0, livery: 18 } as Enemy;
  scrap.shatter(part, 20);
  scrap.clear();
  scrap.shatter(part);
  expect(scrap.parts.every((p) => p.heat === 0)).toBe(true);
});

test('only a destroyed mech explodes on evacuation, without a flash in reduced motion', () => {
  const fx = new WreckEffects();
  const loss: GameEvent = { kind: 'defeat', at: { x: 0, z: 0 } };
  fx.draw([loss], 0.01, false, 1);
  expect(fx.mesh.visible).toBe(false);
  loss.strength = 1;
  fx.draw([loss], 0.01, false, 1);
  expect(kinds(fx)).toContain(1);
  expect(kinds(fx)).toContain(0);
  fx.draw([loss], 0.01, true, 1);
  expect(kinds(fx)).not.toContain(1);
});
