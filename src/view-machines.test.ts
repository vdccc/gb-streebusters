import { expect, test } from 'bun:test';
import { InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { MAX_ENEMIES } from './content';
import { ATTACK_IDS, SUPPORT_IDS } from './expansion/ids';
import type { Footprint } from './expansion/contracts';
import { Game } from './game';
import { Actors } from './view-actors';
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
