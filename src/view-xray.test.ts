import { expect, test } from 'bun:test';
import * as T from 'three';
import { Game } from './game';
import { Actors } from './view-actors';
import {
  XRay,
  XRAY_COLOR,
  XRAY_OPACITY,
  XRAY_RENDER_ORDER,
  XRAY_SOURCE_RENDER_ORDER,
  xrayMaterial,
} from './view-xray';

function ghosts(source: T.Object3D) {
  return source.children.filter((child) => child.userData.xray) as T.Mesh[];
}

function countGhosts(root: T.Object3D) {
  let total = 0;
  root.traverse((object) => {
    if (object.userData.xray) total++;
  });
  return total;
}

function combatGame() {
  const game = new Game();
  game.skip();
  game.deployables = [
    { kind: 'planter', x: 1, z: 2, hp: 12, capacity: 12 },
    { kind: 'barrier', x: 2, z: 2, hp: 18, capacity: 18 },
  ];
  return game;
}

test('xray pass is faint neutral grey and only draws behind environment depth', () => {
  expect(xrayMaterial.color.r).toBeCloseTo(xrayMaterial.color.g, 5);
  expect(xrayMaterial.color.g).toBeCloseTo(xrayMaterial.color.b, 5);
  expect(xrayMaterial.color.getHex()).toBe(XRAY_COLOR);
  expect(xrayMaterial.opacity).toBe(XRAY_OPACITY);
  expect(xrayMaterial.opacity).toBeGreaterThanOrEqual(0.2);
  expect(xrayMaterial.opacity).toBeLessThanOrEqual(0.35);
  // Alpha blending in the opaque queue lets the ghost sit between environment and actors.
  expect(xrayMaterial.transparent).toBe(false);
  expect(xrayMaterial.blending).toBe(T.CustomBlending);
  expect(xrayMaterial.blendSrc).toBe(T.SrcAlphaFactor);
  expect(xrayMaterial.blendDst).toBe(T.OneMinusSrcAlphaFactor);
  expect(xrayMaterial.depthTest).toBe(true);
  expect(xrayMaterial.depthWrite).toBe(false);
  expect(xrayMaterial.depthFunc).toBe(T.GreaterDepth);
  expect(xrayMaterial.fog).toBe(false);
  expect(xrayMaterial.toneMapped).toBe(false);
  expect(XRAY_RENDER_ORDER).toBeGreaterThan(0);
  expect(XRAY_SOURCE_RENDER_ORDER).toBeGreaterThan(XRAY_RENDER_ORDER);
});

test('enemy bodies, tools, fittings and deployed equipment mirror into the ghost pass', () => {
  const actors = new Actors(new T.Quaternion());
  const game = combatGame();
  const fight = game['fight'];
  fight['spawn']('clerk', { x: 2, z: 1 });
  fight['spawn']('developer', { x: 4, z: 1 });
  fight['spawn']('permit', { x: 6, z: 1 });
  actors.draw(game, 0, true);

  for (const name of ['machine-clerk', 'machine-developer', 'machine-permit']) {
    const body = actors.group.getObjectByName(name) as T.InstancedMesh;
    const ghost = ghosts(body)[0] as T.InstancedMesh;
    expect(body.count).toBe(1);
    expect(ghost).toBeDefined();
    expect(ghost.material).toBe(xrayMaterial);
    expect(ghost.geometry).toBe(body.geometry);
    expect(ghost.instanceMatrix).toBe(body.instanceMatrix);
    expect(ghost.count).toBe(body.count);
    expect(ghost.renderOrder).toBe(XRAY_RENDER_ORDER);
    expect(body.renderOrder).toBe(XRAY_SOURCE_RENDER_ORDER);
  }
  actors.group.updateMatrixWorld(true);
  for (const name of ['machine-clerk', 'machine-developer']) {
    const body = actors.group.getObjectByName(name) as T.InstancedMesh;
    expect(ghosts(body)[0].matrixWorld.equals(body.matrixWorld)).toBe(true);
  }

  // Boss weapons and crowd fittings mirror their instanced matrices too.
  const boom = actors.group.getObjectByName('tool-boom') as T.InstancedMesh;
  expect(boom.count).toBe(1);
  expect((ghosts(boom)[0] as T.InstancedMesh).count).toBe(1);
  expect((ghosts(boom)[0] as T.InstancedMesh).instanceMatrix).toBe(boom.instanceMatrix);
  for (const name of ['tool-permit', 'enemy-mast', 'enemy-fins', 'road-roller-drum']) {
    const source = actors.group.getObjectByName(name) as T.InstancedMesh;
    expect(ghosts(source)).toHaveLength(1);
    expect((ghosts(source)[0] as T.InstancedMesh).instanceMatrix).toBe(source.instanceMatrix);
  }

  for (const name of ['equipment-planter', 'equipment-barrier']) {
    const source = actors.group.getObjectByName(name) as T.InstancedMesh;
    const ghost = ghosts(source)[0] as T.InstancedMesh;
    expect(source.count).toBe(1);
    expect(ghost.count).toBe(1);
    expect(ghost.geometry).toBe(source.geometry);
    expect(ghost.instanceMatrix).toBe(source.instanceMatrix);
    expect(ghost.material).toBe(xrayMaterial);
  }

  // Ground telegraphs, shadows and health bars never ghost.
  for (const name of ['enemy-telegraph-marks', 'switchbox-footprint', 'ram-finisher-chevrons']) {
    const marker = actors.group.getObjectByName(name)!;
    expect(countGhosts(marker)).toBe(0);
  }
});

test('ghosts follow moving, growing and dying fleets without duplicating pools', () => {
  const actors = new Actors(new T.Quaternion());
  const game = combatGame();
  const fight = game['fight'];
  fight['spawn']('clerk', { x: 1, z: 1 });
  actors.draw(game, 0, true);
  const source = actors.group.getObjectByName('machine-clerk') as T.InstancedMesh;
  const ghost = ghosts(source)[0] as T.InstancedMesh;
  const matrix = new T.Matrix4();
  source.getMatrixAt(0, matrix);
  expect(matrix.elements[12]).toBeCloseTo(1);
  expect(matrix.elements[14]).toBeCloseTo(1);

  // The ghost shares the source matrix buffer, so a moved bot updates both.
  const enemy = game.enemies[0];
  enemy.x = 5.5;
  enemy.z = -2;
  game.deployables[0].x = 3;
  game.deployables[0].z = 4;
  actors.draw(game, 1, false);
  ghost.getMatrixAt(0, matrix);
  expect(matrix.elements[12]).toBeCloseTo(5.5);
  expect(matrix.elements[14]).toBeCloseTo(-2);
  const planter = actors.group.getObjectByName('equipment-planter') as T.InstancedMesh;
  const planterGhost = ghosts(planter)[0] as T.InstancedMesh;
  planterGhost.getMatrixAt(0, matrix);
  expect(matrix.elements[12]).toBeCloseTo(3);
  expect(matrix.elements[14]).toBeCloseTo(4);
  expect(ghost.count).toBe(source.count);

  // Growing a kind replaces the pooled body; the old ghost is dropped with it.
  for (let i = 0; i < 6; i++) fight['spawn']('clerk', { x: i, z: 2 });
  actors.draw(game, 2, false);
  const grown = actors.group.getObjectByName('machine-clerk') as T.InstancedMesh;
  expect(grown).not.toBe(source);
  expect(grown.count).toBe(7);
  expect(ghosts(source)).toHaveLength(0);
  const grownGhost = ghosts(grown)[0] as T.InstancedMesh;
  expect(grownGhost.count).toBe(7);
  expect(grownGhost.instanceMatrix).toBe(grown.instanceMatrix);

  // Repeated draws reuse the existing ghost meshes and bounded pools.
  const before = countGhosts(actors.group);
  actors.draw(game, 3, false);
  actors.draw(game, 4, true);
  expect(countGhosts(actors.group)).toBe(before);
  expect((ghosts(planter)[0] as T.InstancedMesh).instanceMatrix.count).toBe(
    planter.instanceMatrix.count,
  );

  // Emptying the field hides every ghost through its mirrored count.
  fight.enemies.length = 0;
  game.deployables.length = 0;
  actors.draw(game, 5, true);
  for (const name of ['machine-clerk', 'equipment-planter', 'equipment-barrier']) {
    const mesh = actors.group.getObjectByName(name) as T.InstancedMesh;
    expect(mesh.count).toBe(0);
    expect((ghosts(mesh)[0] as T.InstancedMesh).count).toBe(0);
  }
});

test('player rig and gear pickup mirror their source transforms and geometry', () => {
  const actors = new Actors(new T.Quaternion());
  const game = combatGame();
  game.player.x = 2;
  game.player.z = 3;
  game.pickup = { x: 4, z: 1 };
  actors.draw(game, 0, true);

  const worker = actors['worker'];
  expect(worker.visible).toBe(true);
  const rigGhosts = countGhosts(worker);
  expect(rigGhosts).toBeGreaterThanOrEqual(6);
  for (const name of ['Pilot cab and pulse unit', 'Vector drive']) {
    const part = worker.getObjectByName(name) as T.Mesh;
    const ghost = ghosts(part)[0];
    expect(ghost).toBeDefined();
    expect(ghost.material).toBe(xrayMaterial);
    expect(ghost.geometry).toBe(part.geometry);
  }
  const pickup = actors.group.getObjectByName('gear-pickup') as T.Mesh;
  const pickupGhost = ghosts(pickup)[0];
  expect(pickupGhost).toBeDefined();
  expect(pickupGhost.material).toBe(xrayMaterial);
  expect(pickupGhost.geometry).toBe(pickup.geometry);
  expect(pickupGhost.name).toBe('xray-gear-pickup');

  actors.group.updateMatrixWorld(true);
  const cab = worker.getObjectByName('Pilot cab and pulse unit')!;
  expect(ghosts(cab)[0].matrixWorld.equals(cab.matrixWorld)).toBe(true);

  // Nozzle swaps replace head geometry on the source; every ghost follows its source.
  game.player.nozzle = 'rotary';
  actors.draw(game, 1, false);
  expect(countGhosts(worker)).toBe(rigGhosts);
  let mismatched = 0;
  worker.traverse((object) => {
    if (!object.userData.xray) return;
    const ghost = object as T.Mesh;
    const source = ghost.parent as T.Mesh;
    if (ghost.geometry !== source.geometry) mismatched++;
  });
  expect(mismatched).toBe(0);

  game.pickup = null;
  game.phase = 'summary';
  actors.draw(game, 2, true);
  expect(pickup.visible).toBe(false);
  expect(worker.visible).toBe(false);
});

test('mirrorTree ghosts opaque hierarchies once and skips transparent effects', () => {
  const xray = new XRay();
  const root = new T.Group();
  const chassis = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshLambertMaterial());
  chassis.name = 'boss-chassis';
  const glow = new T.Mesh(
    new T.BoxGeometry(1, 1, 1),
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.4 }),
  );
  const limb = new T.Group();
  const instanced = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshLambertMaterial(), 4);
  instanced.count = 2;
  limb.add(instanced);
  root.add(chassis, glow, limb);

  xray.mirrorTree(root);
  xray.mirrorTree(root);
  const ghost = ghosts(chassis)[0];
  expect(ghost).toBeDefined();
  expect(ghost.material).toBe(xrayMaterial);
  expect(ghost.parent).toBe(chassis);
  expect(ghost.geometry).toBe(chassis.geometry);
  expect(ghost.renderOrder).toBe(XRAY_RENDER_ORDER);
  expect(chassis.renderOrder).toBe(XRAY_SOURCE_RENDER_ORDER);
  expect(instanced.renderOrder).toBe(XRAY_SOURCE_RENDER_ORDER);
  expect(ghosts(glow)).toHaveLength(0);
  const instancedGhost = ghosts(instanced)[0] as T.InstancedMesh;
  expect(instancedGhost.count).toBe(2);
  expect(instancedGhost.instanceMatrix).toBe(instanced.instanceMatrix);
  expect(countGhosts(root)).toBe(2);

  const replacement = new T.BoxGeometry(2, 2, 2);
  chassis.geometry = replacement;
  xray.mirrorTree(root);
  expect(ghost.geometry).toBe(replacement);
  xray.clear();
  expect(countGhosts(root)).toBe(0);
});
