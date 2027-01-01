import { expect, test } from 'bun:test';
import { Color, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { MAX_ENEMIES } from './content';
import { ATTACK_IDS, SUPPORT_IDS } from './expansion/ids';
import type { Footprint } from './expansion/contracts';
import { Game } from './game';
import { Actors } from './view-actors';
import { water } from './view-craft';
import { MachineWarnings } from './view-threats';

const kinds = [...ATTACK_IDS, ...SUPPORT_IDS];

test('changing a mixed fleet to a packed street grows only the occupied chassis and clears old hulls', () => {
  const actors = new Actors(new Quaternion());
  const game = new Game();
  game.skip();
  const fight = game['fight'];
  for (const [index, kind] of kinds.entries()) fight['spawn'](kind, { x: index - 15, z: 2 });
  actors.draw(game, 0, true);
  const signatures = new Set<string>();
  for (const kind of kinds) {
    const mesh = actors.group.getObjectByName(`machine-${kind}`) as InstancedMesh;
    expect(mesh.count).toBe(1);
    expect(mesh.instanceMatrix.count).toBeLessThan(MAX_ENEMIES);
    const vertices = mesh.geometry.getAttribute('position');
    signatures.add(vertices.array.join(','));
  }
  expect(signatures.size).toBe(kinds.length);
  fight.enemies.length = 0;
  for (let i = 0; i < MAX_ENEMIES; i++) fight['spawn']('A03', { x: i % 16, z: Math.floor(i / 16) });
  actors.draw(game, 1, false);
  const crowd = actors.group.getObjectByName('machine-A03') as InstancedMesh;
  expect(crowd.count).toBe(MAX_ENEMIES);
  expect(crowd.geometry.getAttribute('hullRust').count).toBeGreaterThanOrEqual(crowd.count);
  const last = new Matrix4();
  crowd.getMatrixAt(MAX_ENEMIES - 1, last);
  expect(last.elements[12]).toBe((MAX_ENEMIES - 1) % 16);
  expect((actors.group.getObjectByName('machine-S15') as InstancedMesh).count).toBe(0);
  actors.draw(new Game(), 0, true);
  expect(crowd.count).toBe(0);
});

test('wet hulls show blue HP at full or partial health and restore dry colors on expiry', () => {
  const actors = new Actors(new Quaternion());
  const game = new Game();
  game.skip();
  game['fight']['spawn']('clerk', { x: 2, z: 1 });
  game['fight']['spawn']('courier', { x: 3, z: 2 });
  const [whole, hurt] = game.enemies;
  hurt.hp = hurt.capacity / 2;
  actors.draw(game, 0, true);
  const bars = actors['bars']['bars'];
  const dry = new Color();
  const color = new Color();
  const pose = new Matrix4();
  expect(bars.count).toBe(1);
  bars.getColorAt(0, dry);
  bars.getMatrixAt(0, pose);
  const half = pose.elements[0];

  whole.wet = 1;
  hurt.wet = 0.01;
  actors.draw(game, 1, false);
  expect(bars.count).toBe(2);
  for (const [i, unit] of game.enemies.entries()) {
    const mesh = actors.group.getObjectByName(`machine-${unit.kind}`) as InstancedMesh;
    expect(mesh.geometry.getAttribute('hullRust').getZ(0)).toBeGreaterThan(0);
    bars.getColorAt(i, color);
    expect(color.getHex()).toBe(water);
  }
  bars.getMatrixAt(1, pose);
  expect(pose.elements[0]).toBeCloseTo(half);

  whole.wet = hurt.wet = 0;
  actors.draw(game, 2, true);
  expect(bars.count).toBe(1);
  bars.getColorAt(0, color);
  expect(color.getHex()).toBe(dry.getHex());
  const body = actors.group.getObjectByName('machine-clerk') as InstancedMesh;
  expect(body.geometry.getAttribute('hullRust').getZ(0)).toBe(0);
});

test('wet hull tint tracks soak progress and fading wetness continuously', () => {
  const actors = new Actors(new Quaternion());
  const game = new Game();
  game.skip();
  const progress = [0, 0.25, 0.5, 0.75, 1];
  for (let i = 0; i < progress.length; i++) game['fight']['spawn']('clerk', { x: 2 + i, z: 1 });
  const units = game.enemies;
  for (const [i, unit] of units.entries()) Object.assign(unit, { soak: progress[i], wet: 0 });
  actors.draw(game, 0, true);
  const mesh = actors.group.getObjectByName('machine-clerk') as InstancedMesh;
  const hull = mesh.geometry.getAttribute('hullRust');
  for (const [i, value] of progress.entries()) expect(hull.getZ(i)).toBeCloseTo(value, 5);

  const fading = [0.1, 0.3, 0.5, 0.7, 0.9];
  for (const [i, unit] of units.entries()) Object.assign(unit, { soak: 1, wet: fading[i] });
  actors.draw(game, 1, true);
  for (const [i, value] of fading.entries()) expect(hull.getZ(i)).toBeCloseTo(value, 5);
});

test('paired Stapler jaws retain the safe gap across pages, then clear when the lock expires', () => {
  const view = new MachineWarnings();
  const intents: Footprint[] = Array.from({ length: MAX_ENEMIES * 2 }, (_, id) => ({
    id,
    source: 'A04',
    shape: 'line',
    x: id % 2 ? 1 : -1,
    z: -2,
    end: { x: id % 2 ? 1 : -1, z: 3 },
    radius: 0.35,
    remaining: 12,
    duration: 24,
  }));
  view.draw({ intents });
  const matrix = new Matrix4();
  const point = new Vector3();
  let total = 0;
  for (const child of view.group.children) {
    if (!(child instanceof InstancedMesh) || child.name !== 'machine-zones') continue;
    total += child.count;
    expect(child.count).toBeLessThanOrEqual(child.instanceMatrix.count);
    for (let i = 0; i < child.count; i++) {
      child.getMatrixAt(i, matrix);
      point.set(0.5, 0, 0.5).applyMatrix4(matrix);
      expect(point.z).toBeCloseTo(3);
      expect(Math.abs(point.x)).toBeGreaterThan(0.64);
    }
  }
  expect(total).toBe(intents.length);
  for (const mark of intents) mark.remaining = 0;
  view.draw({ intents });
  for (const child of view.group.children)
    if (child instanceof InstancedMesh) expect(child.count).toBe(0);
});
