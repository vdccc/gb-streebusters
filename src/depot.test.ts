import { expect, test } from 'bun:test';
import { PracticeDepot } from './depot';
import { Game, STEP } from './game';
import type { Input } from './model';
import { cellAt } from './world';

test('practice hose cleans and drains the tank without advancing or altering a real shift', () => {
  const depot = new PracticeDepot();
  const shift = new Game();
  const initialTime = depot.game.timer;
  const input: Input = {
    x: 0,
    z: 0,
    aim: { x: 0.5, z: 8 },
    spray: true,
    refill: false,
    burst: true,
    pulse: true,
  };
  const practicePatch = depot.game.map.tiles[cellAt(0.5, 8.5)];
  for (let n = 0; n < 120; n++) depot.step(STEP, input);
  expect(practicePatch.dirt).toBeLessThan(0.8);
  expect(depot.game.player.water).toBeLessThan(100);
  expect(depot.game.timer).toBe(initialTime);
  expect(depot.game.phase).toBe('prep');
  expect(depot.game.enemies.length).toBe(0);
  expect(depot.game.player.pulseCooldown).toBe(0);
  expect(shift.player.water).toBe(100);
  expect(shift.points).toBe(36);
  expect(shift.map.tiles[cellAt(0.5, 8.5)].dirt).toBe(0);
  depot.reset();
  expect(depot.game.player.water).toBe(100);
});

test('practice area has a route to the refill tap and keeps the closed gate solid', () => {
  const depot = new PracticeDepot();
  const p = depot.game.player;
  const input: Input = {
    x: 1,
    z: 0,
    aim: { x: 0.5, z: 8 },
    spray: false,
    refill: false,
    burst: false,
    pulse: false,
  };
  p.water = 70;
  for (let n = 0; n < 32; n++) depot.step(STEP, input);
  expect(p.x).toBeGreaterThan(2);
  expect(p.water).toBeGreaterThan(70);
  for (let n = 0; n < 125; n++) depot.step(STEP, { ...input, x: 0, z: -1 });
  expect(p.z).toBeGreaterThan(7);
});
