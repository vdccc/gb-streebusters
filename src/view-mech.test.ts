import { expect, test } from 'bun:test';
import * as T from 'three';
import { Game, STEP } from './game';
import { isWater, NOZZLE_ORDER } from './nozzles';
import { cabHeading, DRIVE, nozzle, RescueMech } from './view-mech';
import { Waterworks } from './view-water';

test('a deployed curtain uses clipped ends after a swap, without stealing jet lanes or leaving a ghost', () => {
  const game = new Game();
  const water = new Waterworks();
  game.phase = 'combat';
  game.player.nozzle = 'triple';
  game.effects.push({
    source: 'W09',
    id: 1,
    x: 1,
    z: 2,
    end: { x: 4, z: 2 },
    radius: 0.05,
    shape: 'line',
    duration: 1,
    remaining: 1,
  });
  const bounds = new T.Box3();
  const matrix = new T.Matrix4();
  for (const reduced of [false, true]) {
    water.draw(game, STEP, reduced);
    const rails = water.group.getObjectByName('Fitting paths') as T.InstancedMesh;
    expect(rails.visible).toBe(true);
    rails.getMatrixAt(0, matrix);
    bounds
      .setFromBufferAttribute(rails.geometry.getAttribute('position') as T.BufferAttribute)
      .applyMatrix4(matrix);
    expect(bounds.min.x).toBeCloseTo(1);
    expect(bounds.max.x).toBeCloseTo(4);
    expect(bounds.max.y).toBeGreaterThan(0.6);
    const jets = water.group.getObjectByName('Traveling water') as T.Mesh<T.InstancedBufferGeometry>;
    expect(jets.geometry.instanceCount).toBe(0);
    water.clear();
    expect(rails.visible).toBe(false);
  }
  water.draw(game, STEP, false);
  game.effects.length = 0;
  water.draw(game, STEP, false);
  expect(water.group.getObjectByName('Fitting paths')!.visible).toBe(false);
});

test('swapping fittings displays one matching silhouette and anchors each lane on its lip', () => {
  const p = new Game().player;
  const rig = new RescueMech();
  const arm = rig.group.getObjectByName('Pressure arm')!;
  rig.group.position.set(p.x, 0, p.z);
  p.aim = { x: p.x, z: p.z + 5 };
  rig.group.rotation.y = cabHeading(p);
  const shapes = new Set<string>();
  const lanes = { narrow: 1, triple: 3, wide: 5, rotary: 2, hammer: 1, conductor: 1 };
  for (const id of NOZZLE_ORDER) {
    p.nozzle = id;
    rig.pose(p, 0, false, false);
    rig.group.updateMatrixWorld(true);
    const heads = arm.children.filter((c) => c.visible && c.name);
    expect(heads.map((h) => h.name)).toEqual([id]);
    const box = new T.Box3().setFromObject(heads[0]);
    shapes.add(box.getSize(new T.Vector3()).toArray().join(','));
    if (isWater(id)) {
      const tip = nozzle(p, new T.Vector3());
      expect(tip.z).toBeCloseTo(box.max.z, 3);
      expect(tip.x).toBeGreaterThan(box.min.x);
      expect(tip.x).toBeLessThan(box.max.x);
      expect(tip.y).toBeGreaterThan(box.min.y);
      expect(tip.y).toBeLessThan(box.max.y);
      continue;
    }
    const origins = new Set<number>();
    for (let lane = 0; lane < lanes[id]; lane++) {
      const mouth = nozzle(p, new T.Vector3(), lane);
      expect(mouth.z).toBeCloseTo(box.max.z, 2);
      expect(mouth.x).toBeGreaterThan(box.min.x);
      expect(mouth.x).toBeLessThan(box.max.x);
      origins.add(mouth.x);
    }
    expect(origins.size).toBe(lanes[id]);
  }
  expect(shapes.size).toBe(NOZZLE_ORDER.length);
});

test('rotor tails keep flying on their original path after trigger release and turning', () => {
  const game = new Game();
  const water = new Waterworks();
  const jets = water.group.getObjectByName('Traveling water') as T.Mesh<T.InstancedBufferGeometry>;
  const input = {
    x: 0,
    z: 0,
    aim: { x: 0.5, z: 18.5 },
    spray: true,
    pulse: false,
    burst: false,
    refill: false,
    glide: false,
  };
  const player = game.player;
  player.z = 8.5;
  player.nozzle = 'rotary';
  for (let i = 0; i < 7; i++) game.stepPractice(STEP, input);
  water.draw(game, STEP, false);

  const geometry = jets.geometry;
  const coil = geometry.getAttribute('coil');
  const tip = geometry.getAttribute('tip');
  expect(geometry.instanceCount).toBeGreaterThan(2);
  const leading = tip.getZ(0);
  expect(leading).toBeGreaterThan(player.z);
  expect(coil.getW(0)).toBeGreaterThan(0);
  input.spray = false;
  input.aim.x += 8;
  input.aim.z = player.z;
  game.stepPractice(STEP, input);
  water.draw(game, STEP, true);
  expect(geometry.instanceCount).toBeGreaterThan(0);
  expect(tip.getZ(0)).toBeGreaterThan(leading);
  expect(Math.atan2(coil.getX(0), coil.getY(0))).toBeCloseTo(0);
  for (let i = 0; i < 60; i++) game.stepPractice(STEP, input);
  water.draw(game, STEP, true);
  expect(jets.visible).toBe(false);
});

test('a dry cast leaves one narrow packet that moves onward after release', () => {
  const game = new Game();
  Object.assign(game.player, { x: 0.5, z: 8.5, nozzle: 'W04', water: 0 });
  game.resetPractice([], 4);
  const water = new Waterworks();
  const jets = water.group.getObjectByName('Traveling water') as T.Mesh<T.InstancedBufferGeometry>;
  const input = {
    x: 0,
    z: 0,
    aim: { x: 0.5, z: 18.5 },
    spray: true,
    pulse: false,
    burst: false,
    refill: false,
  };
  game.stepPractice(STEP, input);
  expect(game.flights[0].source).toBe('narrow');
  const front = game.flights[0].z;
  input.spray = false;
  game.stepPractice(STEP, input);
  water.draw(game, STEP, true);
  expect(jets.visible).toBe(true);
  expect(jets.geometry.getAttribute('mouth').getZ(0)).toBeCloseTo(front);
  expect(jets.geometry.getAttribute('tip').getZ(0)).toBeGreaterThan(front);
});

test('both jets spool along travel rather than aim, then stop on coast without affecting momentum', () => {
  const g = new Game();
  const p = g.player;
  const rig = new RescueMech();
  const water = new Waterworks();
  const jets = water.group.getObjectByName('Traveling water') as T.Mesh<T.InstancedBufferGeometry>;
  p.aim = { x: p.x, z: p.z + 6 };
  p.glideVelocity = { x: 13, z: 0 };
  p.thrusting = p.gliding = true;
  rig.group.rotation.y = cabHeading(p);
  rig.pose(p, 0, false, false);
  rig.group.updateMatrixWorld(true);
  expect(rig.group.getObjectByName('Vector drive')!.getWorldDirection(new T.Vector3()).x).toBeCloseTo(1);
  water.draw(g, 0.016, false);
  const geo = jets.geometry;
  expect(geo.instanceCount).toBe(2);
  const mouth = geo.getAttribute('mouth');
  const tip = geo.getAttribute('tip');
  const first = tip.getX(0);
  for (let i = 0; i < 2; i++) {
    expect(mouth.getX(i)).toBeCloseTo(p.x - DRIVE.back);
    expect(mouth.getY(i)).toBeCloseTo(DRIVE.height);
    expect(mouth.getZ(i)).toBeCloseTo(p.z + (i === 0 ? 1 : -1) * DRIVE.side);
    expect(tip.getX(i)).toBeLessThan(mouth.getX(i));
  }
  water.draw(g, 0.1, false);
  expect(tip.getX(0)).toBeLessThan(first);
  p.thrusting = false;
  water.draw(g, 0.016, false);
  expect(geo.instanceCount).toBe(0);
  expect(p.glideVelocity.x).toBe(13);
  p.thrusting = true;
  water.draw(g, 0.016, true, 0);
  expect(geo.instanceCount).toBe(2);
});

test('both thrusters return to dry colors on leaving the washed road, even with reduced motion', () => {
  const game = new Game();
  const water = new Waterworks();
  const jets = water.group.getObjectByName('Traveling water') as T.Mesh<T.InstancedBufferGeometry>;
  const style = jets.geometry.getAttribute('style');
  const p = game.player;
  p.gliding = p.thrusting = true;
  p.glideVelocity = { x: 15, z: 0 };
  water.draw(game, STEP, true);
  const dry = style.getW(0);
  p.boosted = true;
  water.draw(game, STEP, true);
  expect(style.getW(0)).not.toBe(dry);
  expect(style.getW(1)).toBe(style.getW(0));
  p.boosted = false;
  water.draw(game, STEP, true);
  expect(style.getW(0)).toBe(dry);
  expect(style.getW(1)).toBe(dry);
});

test('faceted armor leaves clearance below the player marker without adding draw calls', () => {
  const { player } = new Game();
  const rig = new RescueMech();
  const cab = rig.group.getObjectByName('Pilot cab and pulse unit')!;
  const bounds = new T.Box3();
  for (const id of NOZZLE_ORDER) {
    player.nozzle = id;
    rig.pose(player, 1, false, false);
    bounds.setFromObject(cab);
    expect(bounds.max.y).toBeGreaterThan(1.6); // helmet above the shoulder armor
    expect(bounds.max.y).toBeLessThan(1.88); // keep the tracking marker readable
    let meshes = 0;
    let triangles = 0;
    rig.group.traverseVisible((part) => {
      if (!(part instanceof T.Mesh)) return;
      meshes++;
      triangles += (part.geometry.index?.count ?? 0) / 3;
    });
    expect(meshes).toBe(6);
    expect(triangles).toBeLessThan(3_200);
  }
});
