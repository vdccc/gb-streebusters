import { expect, test } from 'bun:test';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import type { EnemyKind, Input } from '../model';
import { applyEdits } from '../rules';
import { buildDistrict } from './layout';
import { LOCKWORKS, Lockworks } from './lockworks';

function crossing(z = -3) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.map = buildDistrict(LOCKWORKS);
  game.scenery.restore([]);
  game.wave = 11;
  game.phase = 'combat';
  game.timer = 30;
  const gates = new Lockworks();
  game.machinery = gates;
  Object.assign(game.player, { x: 4, z });
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) gates.step(game);
  };
  return { game, gates, run, player: game.player };
}

test('dry towpath and protected west cross connect both banks to the service tap', () => {
  for (const setting of ['island', 'canyon'] as const) {
    const map = buildDistrict(LOCKWORKS, setting);
    const at = (x: number, z: number) => map.tiles[cellAt(x, z)];
    for (let z = -9.5; z <= 10.5; z++) {
      expect(at(-11.5, z)).toMatchObject({ reserved: true, solid: false, ground: 'road' });
    }
    for (let x = -10.5; x <= 10.5; x++) {
      expect(at(x, 9.5)).toMatchObject({ solid: false, ground: 'road' });
      for (const z of [-3.5, -2.5, 3.5, 4.5]) {
        expect(at(x, z)).toMatchObject({ ground: 'road', solid: false });
      }
    }
    for (const z of [-4.5, -3.5, -2.5, -1.5, 2.5, 3.5, 4.5, 5.5]) {
      expect(at(4.5, z).reserved).toBeUndefined();
    }
    expect(at(8.5, 3.5).reserved).toBe(true);
    expect(at(0.5, 0.5).solid).toBe(true);
    expect(map.taps[0]).toMatchObject({ x: -12.5, z: -8.5, active: true });
  }
});

test('120 ticks of east current, dry interval, then west current only; reset restarts the warning', () => {
  const { gates, run, player } = crossing();
  run(90);
  expect(player.x).toBe(4);
  run(1);
  expect(player.x).toBeCloseTo(4 + STEP, 10);
  run(119);
  expect(player.x).toBeCloseTo(6, 10);
  expect(player.glideVelocity).toEqual({ x: 0, z: 0 });
  run(150);
  expect(player.x).toBeCloseTo(6, 10);
  player.z = 4;
  run(90);
  expect(player.x).toBeCloseTo(6, 10);
  run(120);
  expect(player.x).toBeCloseTo(4, 10);
  gates.reset();
  player.z = -3;
  run(91);
  expect(player.x).toBeCloseTo(4 + STEP, 10);
});

for (const [z, delay] of [
  [-3, 90],
  [4, 450],
] as const) {
  for (const direction of [-1, 1]) {
    test(`walk out from z=${z} toward ${direction} without retained drift`, () => {
      const { game, run, player } = crossing(z);
      run(delay);
      const input: Input = {
        x: 0,
        z: direction,
        aim: { x: 4, z: -8 },
        spray: true,
        burst: false,
        pulse: false,
      };
      let ticks = 0;
      while (Math.abs(player.z - z) < 1 && ticks < 60) {
        game.step(STEP, input);
        ticks++;
      }
      expect(ticks).toBeLessThan(60);
      expect((player.x - 4) * Math.sign(-z)).toBeGreaterThan(0);
      const dryX = player.x;
      game.step(STEP, input);
      expect(player.x).toBe(dryX);
      expect(player.aim).toEqual({ x: 4, z: -8 });
      expect(player.spraying).toBe(true);
    });
  }
}

test('grounded lights ride the current, but fixed targets, heavy hulls, drones and dashes do not', () => {
  const { game, run, player } = crossing();
  const spawn = (kind: EnemyKind, x: number, fixed = false) =>
    game.spawnFixture({
      id: `${kind}-${x}`,
      kind,
      position: { x, z: -3 },
      controller: fixed ? 'fixed' : 'passive',
      variant: 'normal',
      tick: 0,
      count: 1,
      spacing: 0,
      facing: 0,
    });
  const light = spawn('clerk', -8);
  const heavy = spawn('dozer', -3);
  const drone = spawn('drone', 0);
  const fixed = spawn('clerk', 8, true);
  run(90);
  player.dashAge = 0;
  run(1);
  expect(player.x).toBe(4);
  run(119);
  expect(light.x).toBeCloseTo(-6, 10);
  expect(light.vx).toBe(0);
  expect(heavy.x).toBe(-3);
  expect(drone.x).toBe(0);
  expect(fixed.x).toBe(8);
});

test('a wall stops current without damage; speed edits wait for the next gate', () => {
  const { game, run, player } = crossing(-3.5);
  game.map.tiles[cellAt(5.5, -3.5)].solid = true;
  run(90);
  game.setRules(applyEdits(game.rules, [{ kind: 'number', key: 'hazard.lockworks.speed', value: 0 }]));
  run(120);
  expect(player.x).toBeCloseTo(4.75, 1);
  expect(player.hp).toBe(100);
  player.z = 4;
  const x = player.x;
  run(360);
  expect(player.x).toBe(x);
});
