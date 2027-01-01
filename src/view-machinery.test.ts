import { expect, test } from 'bun:test';
import { Box3, InstancedMesh, Matrix4, Vector3 } from 'three';
import { Exchange } from './expansion/exchange';
import { Lockworks } from './expansion/lockworks';
import { Receiver } from './expansion/receiver';
import { Spillway } from './expansion/spillway';
import { HEADER, VALVES, ValveBank } from './expansion/valves';
import { Game } from './game';
import { MachineryView } from './view-machinery';
import { makeMap } from './world';

function footprint(mesh: InstancedMesh) {
  const transform = new Matrix4();
  const vertex = new Vector3();
  const bounds = new Box3();
  const source = mesh.geometry.getAttribute('position');
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, transform);
    for (let j = 0; j < source.count; j++) {
      vertex.fromBufferAttribute(source, j).applyMatrix4(transform);
      bounds.expandByPoint(vertex);
    }
  }
  return bounds;
}

test('Lockworks current markings appear only while a drill runs', () => {
  const game = new Game();
  game.map = makeMap('lockworks');
  const view = new MachineryView('lockworks');
  const bounds = new Box3();
  function occupied() {
    view.draw(game, false);
    bounds.makeEmpty();
    view.group.traverseVisible((part) => {
      if (part instanceof InstancedMesh && part.count) bounds.union(footprint(part));
    });
    return !bounds.isEmpty();
  }
  expect(occupied()).toBe(false);
  game.machinery = new Lockworks();
  expect(occupied()).toBe(true);
  game.machinery = undefined;
  expect(occupied()).toBe(false);
  view.dispose();
});

test('Spillway keeps the pump housing and reveals pads only for Receiver prep', () => {
  const game = new Game();
  game.map = makeMap('spillway');
  const view = new MachineryView('spillway');
  const pads = view.group.getObjectByName('valve-pads')!;
  const marks = view.group.getObjectByName('pressure-marks') as InstancedMesh;
  view.draw(game, false);
  expect(view.group.getObjectByName('pump-header')!.visible).toBe(true);
  expect(pads.visible).toBe(false);
  expect(marks.count).toBe(0);
  game.receiver = new Receiver(game, new ValveBank());
  view.draw(game, false);
  expect(pads.visible).toBe(true);
  expect(marks.count).toBeGreaterThan(0);
  game.receiver = undefined;
  view.draw(game, false);
  expect(pads.visible).toBe(false);
  expect(marks.count).toBe(0);
  view.dispose();
});

for (const reduced of [false, true]) {
  test(`freight silhouette follows both impact edges on the out-and-back trip, reduced=${reduced}`, () => {
    const game = new Game();
    const yard = new Exchange();
    game.map = makeMap('exchange');
    const view = new MachineryView('exchange');
    view.draw(game, reduced);
    expect(view.group.getObjectByName('fenced-siding')!.visible).toBe(true);
    expect(view.group.getObjectByName('freight-car')).toBeUndefined();
    game.machinery = yard;
    view.draw(game, reduced);
    const car = view.group.getObjectByName('freight-car')!;
    const box = new Box3();
    for (let tick = 0; tick < 840; tick++) {
      yard.step(game);
      view.draw(game, reduced);
      box.setFromObject(car, true);
      const { minX, maxX, minZ, maxZ } = yard.car.current;
      expect(box.min.x).toBeCloseTo(minX, 5);
      expect(box.max.x).toBeCloseTo(maxX, 5);
      expect(box.min.z).toBeCloseTo(minZ, 5);
      expect(box.max.z).toBeCloseTo(maxZ, 5);
    }
    game.machinery = undefined;
    view.draw(game, reduced);
    expect(car.visible).toBe(false);
    view.dispose();
  });

  test(`west return stops at far edge and opens one face; same-map reset closes it, reduced=${reduced}`, () => {
    const game = new Game();
    game.map = makeMap('spillway');
    game.phase = 'combat';
    const boss = new Receiver(game, new ValveBank());
    game.receiver = boss;
    const view = new MachineryView('spillway');
    const strip = view.group.getObjectByName('pressure-strip') as InstancedMesh;
    const hatches = view.group.getObjectsByProperty('name', 'coupling-shutter');
    const west = VALVES[1];
    game.player.x = west.x;
    game.player.z = west.z;
    for (let tick = 1; tick <= 253; tick++) {
      boss.beforeMove();
      if (tick === 151) game.player.z += 2;
      boss.step();
      view.draw(game, reduced);
      if (tick === 210) expect(strip.count).toBe(0);
      if (tick === 211) {
        const bounds = footprint(strip);
        expect(bounds.min.x).toBeCloseTo(HEADER.x - boss.front);
        expect(bounds.min.x).toBeGreaterThan(west.x);
      }
      if (tick === 223 || tick === 252) {
        expect(footprint(strip).max.x).toBeCloseTo(west.x + boss.front);
      }
      if (tick !== 222) continue;
      expect(strip.count).toBe(1);
      const bounds = footprint(strip);
      expect(bounds.min.x).toBeCloseTo(west.x - 1);
      expect(bounds.max.x).toBeCloseTo(HEADER.x);
      expect(bounds.min.z).toBeCloseTo(west.z - 1);
      expect(bounds.max.z).toBeCloseTo(west.z + 1);
    }
    expect(strip.count).toBe(0);
    expect(hatches.map((part) => part.scale.y)).toEqual([1, 0.25, 1]);
    expect(hatches[1].position.x).toBeCloseTo(boss.active!.x);
    boss.damage(boss.active!, 100);
    view.draw(game, reduced);
    expect(hatches[1].scale.y).toBeCloseTo(0.45);
    game.receiver = undefined;
    view.draw(game, reduced);
    expect(hatches.some((part) => part.visible)).toBe(false);
    expect(strip.count).toBe(0);
    view.dispose();
  });
}

test('south discharge is clipped by the pressure baffle at z = 6', () => {
  const game = new Game();
  game.map = makeMap('spillway');
  game.phase = 'combat';
  game.combatTick = 1;
  const street = new Spillway();
  game.machinery = street;
  game.player.x = HEADER.x;
  game.player.z = 9;
  const view = new MachineryView('spillway');
  for (let tick = 0; tick < 144; tick++) {
    street.beforeMove(game);
    street.step(game);
  }
  view.draw(game, false);
  const strip = view.group.getObjectByName('pressure-strip') as InstancedMesh;
  const bounds = footprint(strip);
  expect(bounds.max.z).toBeCloseTo(6);
  expect(bounds.min.z).toBeCloseTo(HEADER.z);
  view.dispose();
});
