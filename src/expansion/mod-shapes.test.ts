import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import { NOZZLES, orbitRadius, ROTOR, rotorPressure } from '../nozzles';
import type { Frame, Pattern } from './behavior';
import { entries } from './mod-shapes';

const input = {
  x: 0,
  z: 0,
  aim: { x: 15.5, z: 0.5 },
  spray: true,
  pulse: false,
  burst: false,
  refill: false,
};
const frame: Frame = { input, aim: { x: 1, z: 0 }, held: true, selected: true, paid: true, rank: 1 };

function yard(id: keyof typeof entries) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.phase = 'combat';
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  for (const tile of game.map.tiles) {
    tile.solid = false;
    tile.dirt = 0;
  }
  const nozzle = id < 'M10' ? 'wide' : 'rotary';
  Object.assign(game.player, { x: 0.5, z: 0.5, nozzle, mutator: id });
  const mod = entries[id].behavior.create();
  function shoot() {
    const shot: Pattern = {
      angles: NOZZLES[nozzle].angles,
      damage: 1,
      push: 1,
      width: 0.32,
      reach: 10,
      spread: 0,
      propDamage: 1,
      gap: false,
      rotorPhase: 0,
      rotorRadius: 1,
      pierce: 0,
      secondaryScale: 1,
      heading: 0,
      cost: 1,
      recoil: 0,
    };
    mod.pattern!(game.combat, frame, shot);
    return shot;
  }
  function hull(x: number, z: number, kind: 'clerk' | 'dozer' = 'clerk') {
    return game.spawnFixture({
      id: String(game.enemies.length),
      kind,
      variant: 'normal',
      position: { x, z },
      facing: Math.PI,
      tick: 0,
      count: 1,
      spacing: 0,
      controller: 'fixed',
      hp: 100,
    });
  }
  return { game, shoot, hull };
}

test('Dustpan funnels mirrored side contacts, halves forward push and cannot drag a heavy', () => {
  const { game, shoot, hull } = yard('M07');
  const shove = shoot().shapes!.shove!;
  for (const side of [-1, 1]) {
    const unit = hull(4.5, 0.5 + side);
    shove(game.combat, unit, 0, side < 0 ? 1 : 2, 1);
    expect(unit.vx).toBeCloseTo(0.5);
    expect(unit.vz).toBeCloseTo(-side);
  }
  const dozer = hull(6.5, 2.5, 'dozer');
  shove(game.combat, dozer, 0, 4, 1);
  expect(dozer.vz).toBe(0);
  expect(dozer.vx).toBeGreaterThan(0);
  const near = hull(2.5, 0.51);
  shove(game.combat, near, 0, 2, 1);
  expect(near.vz).toBeLessThan(0);
  expect(near.z + near.vz / 6).toBeCloseTo(0.5);
});

test('Storm Grate wetting reaches past the damaging lanes; overlapping contacts only damage once', () => {
  const { game, shoot, hull } = yard('M08');
  const fan = shoot().shapes!.fan!;
  expect(fan(3).reach / fan(1).reach).toBeCloseTo(1.4);
  const overlap = hull(2.5, 1.35);
  const outer = hull(7, 0.5 - 6.5 * Math.tan(0.48));
  for (let i = 0; i < 55; i++) game.step(STEP, input);
  expect(outer.wet).toBeGreaterThan(0);
  expect(outer.hp).toBe(100);
  expect(overlap.wet).toBe(0);
  const before = overlap.hp;
  game.step(STEP, input);
  expect(before - overlap.hp).toBeCloseTo(33 * STEP * NOZZLES.wide.damage);
});

test('Squeegee cleans one spot at twice normal speed, then the center advances again', () => {
  const { game, shoot } = yard('M09');
  expect(shoot().angles).toHaveLength(3);
  for (let i = 0; i < 18; i++) game.step(STEP, input);
  const dirt = game.map.tiles[cellAt(3.5, 0.5)];
  dirt.dirt = 0.09;
  game.step(STEP, input);
  expect(dirt.dirt).toBeCloseTo(0.09 - 2 * 1.45 * STEP);
  const scrub = game.flights.find((p) => p.lane === 0 && p.from.x < 3 && p.x >= 3 - 1e-8);
  expect(scrub?.x).toBeCloseTo(3);
  game.step(STEP, input);
  expect(dirt.dirt).toBe(0);
  for (let i = 0; i < 8; i++) game.step(STEP, input);
  expect(game.player.streamEnd.x).toBeGreaterThan(4);
  expect(game.player.streamLanes).toHaveLength(3);
});

test('Waist Ring trades pressure near and far for midrange pressure without exceeding muzzle power', () => {
  const radius = yard('M10').shoot().shapes!.radius!;
  for (const depth of [0, 2, 2.75, 3, 4, 5, 5.25, 6]) {
    const middle = depth >= 3 && depth <= 5;
    const scale = middle ? 0.5 : depth === 2.75 || depth === 5.25 ? 0.95 : 1.4;
    expect(radius(depth)).toBeCloseTo(orbitRadius(depth) * scale);
    const pressure = rotorPressure(depth, radius(depth));
    expect(pressure).toBeLessThanOrEqual(1);
    if (depth > 0) expect(pressure > rotorPressure(depth)).toBe(middle || scale < 1);
  }
});

test('Governor detects both extrema between samples, holds each exactly once, still clips walls', () => {
  const { game, shoot } = yard('M11');
  const counts = [0, 0];
  for (let tick = 0; tick < 60; tick++) {
    const shot = shoot();
    expect(shot.reach).toBeCloseTo(8);
    const separation = Math.cos(3 * ROTOR.pitch - shot.rotorPhase);
    if (Math.abs(separation) > 1 - 1e-10) counts[Number(separation > 0)]++;
  }
  expect(counts).toEqual([12, 12]);
  game.map.tiles[cellAt(2.5, 0.5)].solid = true;
  for (let tick = 0; tick < 12; tick++) game.step(STEP, input);
  expect(game.player.streamLanes).toHaveLength(2);
  for (const lane of game.player.streamLanes) expect(lane.at.x).toBeLessThanOrEqual(2.001);
});

test('Flywheel keeps phase across release and dash, counts only glide ticks and reverses twice', () => {
  const { game, shoot } = yard('M12');
  expect(shoot().damage).toBeCloseTo(0.75);
  game.player.gliding = true;
  for (let i = 0; i < 10; i++) shoot();
  game.player.dashTime = 0.1;
  const dash = shoot();
  expect(dash.rotorPhase).toBeCloseTo(12 * ROTOR.speed * STEP);
  game.player.dashTime = 0;
  for (let i = 0; i < 5; i++) shoot();
  const reversed = shoot();
  expect(reversed.damage).toBe(1);
  expect(reversed.rotorPhase).toBeCloseTo(16 * ROTOR.speed * STEP);
  for (let i = 0; i < 14; i++) shoot();
  expect(shoot().rotorPhase).toBeCloseTo(3 * ROTOR.speed * STEP);

  for (let i = 0; i < 5; i++) game.step(STEP, input);
  const phase = game.flights.at(-1)!.phase!;
  game.step(STEP, { ...input, spray: false });
  game.step(STEP, input);
  expect(game.flights.at(-1)!.phase).toBeCloseTo(phase + ROTOR.speed * STEP);
});
