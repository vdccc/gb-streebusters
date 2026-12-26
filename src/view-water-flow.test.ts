import { expect, test } from 'bun:test';
import { Vector3 } from 'three';
import { BURST_LANE, THRUSTER_LANE, WaterStreamBank } from './view-water-jets';
import { coastalWind, MistBank, mistBudget } from './view-water-mist';

test('five lanes use their actual collision tips in one draw; airborne tails leave the muzzle on release', () => {
  const jets = new WaterStreamBank();
  const from = new Vector3(0.3, 0.86, 0);
  for (let i = 0; i < 5; i++)
    jets.feed(i, from, { x: 4 + i * 0.3, z: i - 2 }, 'wide', 1, 0.9, 0.016, false);
  jets.draw(0.016, false);
  const g = jets.mesh.geometry;
  expect(g.instanceCount).toBe(5);
  for (let i = 0; i < 5; i++) {
    expect(g.getAttribute('tip').getZ(i)).toBe(i - 2);
    expect(g.getAttribute('stream').getY(i)).toBe(1);
  }
  jets.draw(0.022, false);
  expect(g.instanceCount).toBe(5);
  expect(g.getAttribute('stream').getX(0)).toBeGreaterThan(0);
  jets.draw(0.19, false);
  expect(jets.mesh.visible).toBe(false);
  jets.feed(BURST_LANE, from, { x: 4, z: 0 }, 'burst', 1, 1, 0.016, false);
  jets.draw(0.016, false);
  expect(g.instanceCount).toBe(1);
  expect(g.getAttribute('stream').getY(0)).toBeLessThan(1);
  jets.clear();
  expect(g.instanceCount).toBe(0);
});

test('switching from Fan to Conductor keeps one clipped column in reduced motion', () => {
  const jets = new WaterStreamBank();
  const origin = new Vector3(0, 0.86, 0);
  for (let i = 0; i < 5; i++) jets.feed(i, origin, { x: 5, z: i - 2 }, 'wide', 1, 1, 0.016, true);
  jets.draw(0.016, true);
  const g = jets.mesh.geometry;
  expect(g.instanceCount).toBe(5);

  jets.feed(0, origin, { x: 1.25, z: 0 }, 'conductor', 1, 1, 0.016, true);
  jets.draw(0.016, true);
  expect(g.instanceCount).toBe(1);
  expect(g.getAttribute('tip').getX(0)).toBe(1.25);
  expect(g.getAttribute('tip').getZ(0)).toBe(0);
  expect(g.getAttribute('sweep').getY(0)).toBe(0);
  jets.draw(0.016, true);
  expect(jets.mesh.visible).toBe(false);
});

test('thrusters share the hose batch but cut off instantly, even while the hose tail travels', () => {
  const jets = new WaterStreamBank();
  const origin = new Vector3(0, 0.62, 0);
  for (let i = 0; i < 5; i++) jets.feed(i, origin, { x: 4, z: i - 2 }, 'wide', 1, 0.9, 0.016, false);
  jets.feed(BURST_LANE, origin, { x: 4, z: 0 }, 'burst', 1, 1, 0.016, false);
  jets.feed(THRUSTER_LANE, origin, { x: -2, z: -0.5 }, 'thruster', 0.8, 0.9, 0.016, false);
  jets.feed(THRUSTER_LANE + 1, origin, { x: -2, z: 0.5 }, 'thruster', 0.8, 0.9, 0.016, false);
  jets.draw(0.016, false);
  const g = jets.mesh.geometry;
  expect(g.instanceCount).toBe(8);
  expect(g.getAttribute('tip').getZ(THRUSTER_LANE)).toBe(-0.5);
  expect(g.getAttribute('tip').getZ(THRUSTER_LANE + 1)).toBe(0.5);
  expect(g.getAttribute('stream').getW(THRUSTER_LANE)).toBe(1);
  expect(g.getAttribute('stream').getW(0)).toBe(0);
  expect(g.getAttribute('tip').getY(THRUSTER_LANE)).toBeCloseTo(0.475);
  jets.draw(0.016, false);
  expect(g.instanceCount).toBe(6); // Five detached hose lanes and the timed burst, no burning engines.
  expect(g.getAttribute('stream').getX(0)).toBeGreaterThan(0);
  jets.draw(0.16, false);
  expect(g.instanceCount).toBe(1); // Only the separate timed burst remains.
});

test('sweeping the hose bends the column, not its clipped tip; reduced motion removes curl lag and tails', () => {
  const jets = new WaterStreamBank();
  const origin = new Vector3(0, 0.86, 0);
  jets.feed(0, origin, { x: 7, z: 0 }, 'narrow', 1, 1, 0.016, false);
  jets.draw(0.016, false);
  jets.feed(0, origin, { x: 0, z: 7 }, 'narrow', 1, 1, 0.016, false);
  jets.draw(0.016, false);
  const g = jets.mesh.geometry;
  expect(g.getAttribute('sweep').getX(0)).toBeGreaterThan(0.1);
  expect(g.getAttribute('tip').getZ(0)).toBe(7);
  jets.feed(0, origin, { x: -4, z: 0 }, 'narrow', 1, 1, 0.016, true);
  jets.draw(0.016, true);
  expect(g.getAttribute('sweep').getX(0)).toBeCloseTo(0);
  jets.draw(0.016, true);
  expect(g.instanceCount).toBe(0);
});

test('an impact cloud grows, rises and drifts with one changing wind then expires', () => {
  const bank = new MistBank();
  bank.configure(0, 1, 0, false);
  bank.add(0, 0.15, 0, 0, 0, true);
  bank.draw(0.01);
  const g = bank.mesh.geometry;
  const centers = g.getAttribute('centerSize');
  const radius = centers.getW(0);
  for (let i = 0; i < 40; i++) {
    bank.configure(0.016, 1, 0, false);
    bank.draw(0.016);
  }
  expect(centers.getX(0)).toBeGreaterThan(0.45);
  expect(centers.getY(0)).toBeGreaterThan(0.25);
  expect(centers.getZ(0)).toBeLessThan(-0.2);
  expect(centers.getW(0)).toBeGreaterThan(radius);
  expect(coastalWind(13)).not.toEqual(coastalWind(0));
  for (let i = 0; i < 100; i++) bank.draw(0.016);
  expect(bank.mesh.visible).toBe(false);
});

test('the mist pool caps overdraw, scales with crowds and stops immediately for reduced motion', () => {
  const bank = new MistBank();
  const spawn = () => {
    for (let i = 0; i < 150; i++) bank.add(0, 0.1, 0, 0, 0, true);
    bank.draw(0.016);
  };
  bank.configure(0.016, 1, 0, false);
  spawn();
  expect(bank.mesh.geometry.instanceCount).toBe(mistBudget(1, 0, false));
  bank.configure(0.016, 0.3, 100, false);
  spawn();
  expect(bank.mesh.geometry.instanceCount).toBeLessThanOrEqual(7);
  bank.configure(0.016, 0.3, 100, true);
  spawn();
  expect(bank.mesh.geometry.instanceCount).toBe(0);
  bank.configure(0.016, 1, 0, false);
  bank.draw(0.016);
  expect(bank.mesh.visible).toBe(false);
});

test('Hammer draws a detached, advancing slug with no beam between pump beats', () => {
  const jets = new WaterStreamBank();
  const stream = jets.mesh.geometry.getAttribute('stream');
  const from = new Vector3(0, 1, 0);
  for (const reduced of [true, false]) {
    let previous = -1;
    for (const phase of [0, 0.45, 0.95]) {
      jets.feed(0, from, { x: 6, z: 0 }, 'hammer', 1, 1, 1 / 60, reduced, undefined, phase);
      jets.draw(1 / 60, reduced);
      expect(stream.getX(0)).toBeGreaterThan(previous);
      expect(6 * (stream.getY(0) - stream.getX(0))).toBeCloseTo(2.2);
      expect(stream.getY(0)).toBeLessThanOrEqual(1);
      previous = stream.getX(0);
    }
    jets.draw(1 / 60, reduced);
    expect(jets.mesh.visible).toBe(false);
  }
});
