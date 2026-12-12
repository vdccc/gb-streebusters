import { expect, test } from 'bun:test';
import * as T from 'three';
import { Game } from './game';
import { NOZZLE_ORDER } from './nozzles';
import { cabHeading, DRIVE, nozzle, RescueMech } from './view-mech';
import { Waterworks } from './view-water';

test('swapping fittings displays one matching silhouette and anchors each lane on its lip', () => {
  const p = new Game().player;
  const rig = new RescueMech();
  const arm = rig.group.getObjectByName('Pressure arm')!;
  rig.group.position.set(p.x, 0, p.z);
  p.aim = { x: p.x, z: p.z + 5 };
  rig.group.rotation.y = cabHeading(p);
  const shapes = new Set<string>();
  const lanes = { narrow: 1, triple: 3, wide: 5, rotary: 2, hammer: 1 };
  for (const id of NOZZLE_ORDER) {
    p.nozzle = id;
    rig.pose(p, 0, false, false);
    rig.group.updateMatrixWorld(true);
    const heads = arm.children.filter((c) => c.visible && c.name);
    expect(heads.map((h) => h.name)).toEqual([id]);
    const box = new T.Box3().setFromObject(heads[0]);
    shapes.add(box.getSize(new T.Vector3()).toArray().join(','));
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
  expect(shapes.size).toBe(5);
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
