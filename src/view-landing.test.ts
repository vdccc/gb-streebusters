import { expect, test } from 'bun:test';
import { InstancedMesh } from 'three';
import { berthFor, type LandingCraft } from './landing';
import { LandingView } from './view-landing';

test('craft renders the booked seats, moving ramp and bounded wake quality', () => {
  const fleet = new LandingView();
  const berth = berthFor(21, 'south');
  const craft: LandingCraft = {
    berth,
    quay: 'south',
    phase: 'approach',
    x: berth.lip.x,
    z: berth.lip.z + 5,
    wake: 0.8,
    ramp: 0,
    crossing: 0,
    cargo: Array.from({ length: 8 }, () => ({ kind: 'clerk', escort: true })),
    unloaded: 0,
  };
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
  expect(ramp.rotation.x).toBeCloseTo(0.06);
  expect(wake.count).toBe(0);
  fleet.draw([], 2, true, 1);
  expect(fleet.group.visible).toBe(false);
});
