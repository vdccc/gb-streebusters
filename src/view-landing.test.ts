import { expect, test } from 'bun:test';
import { InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { Game } from './game';
import { BEARINGS, berthFor, type Berth, type Cargo, type LandingCraft } from './landing';
import { Actors } from './view-actors';
import { LandingView } from './view-landing';

function sailing(berth: Berth, offset: number): LandingCraft {
  return {
    berth,
    transport: berth.transport,
    progress: 0,
    bearing: berth.bearing,
    phase: 'approach',
    x: berth.lip.x + berth.outward.x * offset,
    z: berth.lip.z + berth.outward.z * offset,
    wake: 0.8,
    ramp: 0,
    crossing: 0,
    cargo: Array.from({ length: 8 }, () => ({ kind: 'clerk', escort: true })),
    unloaded: 0,
  };
}

test('craft renders the booked seats, moving ramp and bounded wake quality', () => {
  const fleet = new LandingView();
  const craft = sailing(berthFor('croatia', 'S'), 5);
  fleet.draw([craft], 1, false, 1);
  const vessel = fleet.group.children[0];
  const ramp = vessel.getObjectByName('landing-ramp')!;
  const cargo = vessel.getObjectByName('landing-craft-clankers') as InstancedMesh;
  const wake = vessel.getObjectByName('landing-craft-wake') as InstancedMesh;
  expect(ramp.rotation.x).toBeLessThan(-1);
  expect(cargo.count).toBe(8);
  expect(wake.count).toBe(12);
  fleet.draw([{ ...craft, unloaded: 3, ramp: 1, phase: 'unload' }], 2, true, 0.3);
  expect(cargo.count).toBe(5);
  const tip = ramp.localToWorld(new Vector3(0, 0.14, 2.5));
  expect(tip.y).toBeGreaterThan(0);
  expect(tip.y).toBeLessThan(0.08);
  expect(wake.count).toBe(0);
  fleet.draw([], 2, true, 1);
  expect(fleet.group.visible).toBe(false);
});

test('each approach marks its apron and releases the correct files even after a partial row', () => {
  const fleet = new LandingView();
  const vessel = fleet.group.children[0];
  const cargo = vessel.getObjectByName('landing-craft-clankers') as InstancedMesh;
  const mark = vessel.getObjectByName('landing-apron')!;
  const matrix = new Matrix4();
  const at = new Vector3();
  function check(berth: Berth) {
    const craft = sailing(berth, 13);
    fleet.draw([craft], 1, true, 1);
    expect(mark.visible).toBe(true);
    const ship = vessel.getObjectByName('landing-ship')!;
    expect(ship.visible).toBe(berth.transport === 'ship');
    if (ship.visible) {
      ship.getWorldPosition(at);
      expect(at.x).toBeCloseTo(craft.x);
      expect(at.z).toBeCloseTo(craft.z);
    }
    mark.getWorldPosition(at);
    expect(at.x).toBeCloseTo(berth.apron.x);
    expect(at.z).toBeCloseTo(berth.apron.z);
    vessel.getWorldDirection(at);
    expect(at.x).toBeCloseTo(-berth.outward.x);
    expect(at.z).toBeCloseTo(-berth.outward.z);

    const docked = sailing(berth, 4);
    docked.phase = 'unload';
    docked.ramp = docked.crossing = 1;
    docked.unloaded = 1;
    fleet.draw([docked], 2, true, 1);
    for (const [seat, file] of [0, 2, 1].entries()) {
      cargo.getMatrixAt(seat, matrix);
      cargo.localToWorld(at.setFromMatrixPosition(matrix));
      expect(at.x).toBeCloseTo(berth.files[file][0].x);
      expect(at.z).toBeCloseTo(berth.files[file][0].z);
    }
    docked.phase = 'depart';
    fleet.draw([docked], 3, true, 1);
    expect(mark.visible).toBe(false);
    expect(cargo.count).toBe(0);
  }

  for (const district of ['croatia', 'europe', 'canada'] as const) {
    for (const bearing of BEARINGS) {
      check(berthFor(district, bearing, 'island'));
      check(berthFor(district, bearing, 'canyon'));
    }
  }
});

test('blocked cargo holds its crossing pose while the ship waits', () => {
  const fleet = new LandingView();
  const craft = sailing(berthFor('canada', 'NW'), 4);
  craft.phase = 'unload';
  craft.ramp = 1;
  craft.crossing = 0.88;
  const cargo = fleet.group.getObjectByName('landing-craft-clankers') as InstancedMesh;
  const before = new Matrix4();
  const after = new Matrix4();
  fleet.draw([craft], 1, false, 1);
  cargo.getMatrixAt(0, before);
  fleet.draw([craft], 1.8, false, 1);
  cargo.getMatrixAt(0, after);
  expect(before.equals(after)).toBe(true);
});

test('a carrier crosses, lowers a latched pallet, holds for a blocked row and lifts clear', () => {
  const fleet = new LandingView();
  const craft = sailing(berthFor('europe', 'E', 'canyon'), 9);
  const deck = fleet.group.getObjectByName('freight-deck')!;
  const latch = fleet.group.getObjectByName('pallet-latch')!;
  const carrier = fleet.group.getObjectByName('freight-carrier')!;
  const cargo = fleet.group.getObjectByName('landing-craft-clankers') as InstancedMesh;
  const at = new Vector3();
  fleet.draw([craft], 1, false, 1);
  expect(deck.getWorldPosition(at).x).toBeCloseTo(craft.berth.lip.x + 9);
  expect(carrier.visible).toBe(true);
  expect(deck.position.y).toBeGreaterThan(2);
  expect(latch.rotation.x).toBe(0);

  craft.phase = 'ramp';
  craft.progress = 1;
  craft.ramp = 0.5;
  fleet.draw([craft], 2, false, 1);
  expect(deck.position.y).toBeGreaterThan(0);
  expect(deck.position.y).toBeLessThan(1.5);
  expect(deck.getWorldPosition(at).x).toBeLessThan(craft.berth.lip.x);
  expect(latch.rotation.x).toBe(0);

  craft.phase = 'unload';
  craft.unloaded = 3;
  craft.ramp = 1;
  craft.crossing = 0.88;
  fleet.draw([craft], 3, false, 1);
  expect(deck.position.y).toBe(0);
  expect(latch.rotation.x).toBeGreaterThan(Math.PI / 2);
  expect(cargo.count).toBe(5);
  const before = new Matrix4();
  const after = new Matrix4();
  cargo.getMatrixAt(0, before);
  fleet.draw([craft], 3.8, false, 1);
  cargo.getMatrixAt(0, after);
  expect(before.equals(after)).toBe(true);

  craft.phase = 'depart';
  craft.progress = 0.6;
  craft.ramp = 0;
  fleet.draw([craft], 5, false, 1);
  expect(deck.position.y).toBeGreaterThan(1);
  expect(carrier.getWorldPosition(at).x).toBeGreaterThan(craft.berth.lip.x);
});

test('the loaded spring throws a pod across the chasm, then its shell opens at the site', () => {
  const fleet = new LandingView();
  const craft = sailing(berthFor('canada', 'NW', 'canyon'), 9);
  const deck = fleet.group.getObjectByName('freight-deck')!;
  const shell = fleet.group.getObjectByName('freight-pod')!;
  const arm = fleet.group.getObjectByName('spring-arm')!;
  const at = new Vector3();
  fleet.draw([craft], 0, false, 0.3);
  expect(shell.visible).toBe(true);
  expect(arm.rotation.x).toBe(0);
  arm.getWorldPosition(at);
  expect(at.x).toBeCloseTo(craft.berth.lip.x - 9 * Math.SQRT1_2);
  expect(at.z).toBeCloseTo(craft.berth.lip.z - 9 * Math.SQRT1_2);
  craft.progress = 0.59;
  fleet.draw([craft], 1, false, 0.3);
  expect(arm.rotation.x).toBeCloseTo(Math.PI / 2);
  expect(deck.position.y).toBeGreaterThan(5);
  expect(shell.children[0].rotation.z).toBeCloseTo(0);

  craft.phase = 'unload';
  craft.progress = craft.ramp = 1;
  fleet.draw([craft], 2, false, 0.3);
  expect(deck.position.y).toBeCloseTo(0);
  expect(deck.getWorldPosition(at).z).toBeGreaterThan(craft.berth.lip.z);
  expect(shell.children[0].rotation.z).toBeGreaterThan(1.5);
  expect(shell.children[1].rotation.z).toBeLessThan(-1.5);
  craft.phase = 'depart';
  craft.ramp = 0;
  fleet.draw([craft], 4, false, 0.3);
  expect(deck.position.y).toBeLessThan(-8);
});

test('reduced aerial arrivals keep still poses and clear pooled rigs when the wave ends', () => {
  const fleet = new LandingView();
  const craft = [
    sailing(berthFor('croatia', 'S', 'canyon'), 9),
    sailing(berthFor('croatia', 'NE', 'canyon'), 9),
  ];
  fleet.draw(craft, 0, true, 1);
  const decks = fleet.group.children.map((slot) => slot.getObjectByName('freight-deck')!);
  const poses = decks.map((deck) => deck.position.clone());
  for (const item of craft) item.progress = 0.7;
  fleet.draw(craft, 1, true, 1);
  for (const [i, deck] of decks.entries()) expect(deck.position.equals(poses[i])).toBe(true);
  for (const item of craft) item.phase = 'unload';
  fleet.draw(craft, 2, true, 1);
  for (const deck of decks) expect(deck.position.y).toBeCloseTo(0);
  fleet.draw([], 3, true, 1);
  for (const slot of fleet.group.children) expect(slot.visible).toBe(false);
});

test('a Roller drum follows its booked seat across ship, pallet and pod until unloaded', () => {
  const fleet = new LandingView();
  const slot = fleet.group.children[0];
  const cargo = slot.getObjectByName('landing-craft-clankers') as InstancedMesh;
  const drum = slot.getObjectByName('landing-roller-drum') as Mesh;
  drum.geometry.computeBoundingBox();
  const center = drum.geometry.boundingBox!.getCenter(new Vector3());
  const seat = new Matrix4();
  for (const berth of [
    berthFor('europe', 'N'),
    berthFor('europe', 'W', 'canyon'),
    berthFor('europe', 'NE', 'canyon'),
  ]) {
    const craft = sailing(berth, 4);
    craft.cargo = craft.cargo.map<Cargo>((item, i) =>
      i === 4 ? { kind: 'dozer', escort: false, roller: true } : item,
    );
    craft.phase = 'unload';
    craft.ramp = 1;
    craft.crossing = 0.8;
    for (const unloaded of [0, 3]) {
      craft.unloaded = unloaded;
      fleet.draw([craft], 1, true, 1);
      expect(drum.visible).toBe(true);
      cargo.getMatrixAt(4 - unloaded, seat);
      const local = cargo.worldToLocal(drum.localToWorld(center.clone())).applyMatrix4(seat.invert());
      expect(local.x).toBeCloseTo(0);
      expect(local.z).toBeGreaterThan(0.15);
      expect(local.z).toBeLessThan(0.35);
    }
    craft.unloaded = 5;
    fleet.draw([craft], 2, true, 1);
    expect(drum.visible).toBe(false);
  }
});

test('the Roller and its stripes track a displaced, clipped lock even with reduced motion', () => {
  const game = new Game();
  game.skip();
  const fight = game['fight'];
  fight['spawn']('dozer', { x: 2, z: 2 });
  fight['spawn']('dozer', { x: 4, z: 2 });
  const roller = fight.enemies[0];
  roller.roller = true;
  roller.windup = 0.75;
  roller.facing = 0;
  const lock = { dx: -0.8, dz: 0.6, left: 8, length: 5.3 };
  roller.roll = lock;
  const actors = new Actors(new Quaternion());
  const drum = actors.group.getObjectByName('road-roller-drum') as InstancedMesh;
  const marks = actors.group.getObjectByName('enemy-telegraph-marks') as InstancedMesh;
  const matrix = new Matrix4();
  const point = new Vector3();

  for (const reduced of [true, false]) {
    actors.draw(game, 1, reduced);
    expect(drum.count).toBe(1);
    drum.getMatrixAt(0, matrix);
    point.set(0, 0, 1).transformDirection(matrix);
    expect(point.x).toBeCloseTo(lock.dx);
    expect(point.z).toBeCloseTo(lock.dz);
    expect(marks.count).toBeGreaterThan(3);
    let reach = 0;
    for (let i = 0; i < marks.count; i++) {
      marks.getMatrixAt(i, matrix);
      const vertices = marks.geometry.getAttribute('position');
      for (let j = 0; j < vertices.count; j++) {
        point.fromBufferAttribute(vertices, j).applyMatrix4(matrix);
        const along = (point.x - roller.x) * lock.dx + (point.z - roller.z) * lock.dz;
        expect(along).toBeGreaterThanOrEqual(-1e-5);
        reach = Math.max(reach, along);
      }
    }
    expect(reach).toBeCloseTo(lock.length);
    roller.windup = 0;
    roller.x += 1;
    lock.length = 2.4;
  }
  roller.hp = 0;
  actors.draw(game, 2, true);
  expect(marks.count).toBe(0);
  expect(drum.count).toBe(0);
});
