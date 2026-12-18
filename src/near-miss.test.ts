import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { ThreatRack, threatPattern } from './threats';
import { cellAt } from './world';

const open = () => false;
const idle = { x: 0, z: 0, aim: { x: 5, z: 0 }, spray: false, burst: false, pulse: false };

function shoot(rack: ThreatRack, x = -2) {
  const pattern = threatPattern('developer', 6)!;
  const fan = rack.arm(1, { x, z: 0 }, idle.aim, pattern, open)!;
  rack.fire(1, fan, pattern);
}

test('Near Miss is a swept pass, never an approach, direct hit, distant shot or blocked shot', () => {
  const rack = new ThreatRack();
  let hits = 0;
  let grazes = 0;
  function step(seconds: number, z: number, blocked: (i: number) => boolean = open) {
    rack.step(
      seconds,
      { x: 0, z },
      blocked,
      () => hits++,
      () => grazes++,
    );
  }
  shoot(rack);
  step(1.4 / 9, 0);
  expect(grazes).toBe(0);
  step(0.2, 0);
  expect(hits).toBe(1);
  rack.clear();
  shoot(rack);
  step(0.4, 0.9);
  rack.clear();
  shoot(rack);
  step(0.4, 0.6, (i) => i === cellAt(-0.2, 0));
  expect(grazes).toBe(0);
  rack.clear();
  shoot(rack);
  step(0.4, 0.6);
  expect(grazes).toBe(1);
  expect(hits).toBe(1);
});

test('one credit per bolt even on a second pass; pooled bodies can graze again', () => {
  const rack = new ThreatRack();
  let count = 0;
  const step = (x: number) =>
    rack.step(
      0.1,
      { x, z: 0.6 },
      open,
      () => {
        throw Error('hit');
      },
      () => count++,
    );
  shoot(rack, -0.5);
  const original = rack.bolts[0];
  step(0);
  step(1);
  expect(count).toBe(1);
  rack.clear();
  shoot(rack, -0.5);
  expect(rack.bolts[0]).toBe(original);
  step(0);
  expect(count).toBe(2);
});

test('only gliding earns up to one second per Pulse, without water or HP refunds', () => {
  const game = new Game(false, 67, false);
  game.skip();
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  const fight = new Fight(game);
  const p = game.player;
  Object.assign(p, { x: 0, z: 0.6, hp: 77, water: 100 });
  game.notice = null;
  const pass = () => {
    fight.threats.clear();
    shoot(fight.threats, -0.05);
    fight.step(STEP, idle);
  };
  fight.step(STEP, { ...idle, pulse: true });
  pass();
  expect(p.pulseCooldown).toBe(5);
  p.gliding = true;
  pass();
  expect(p.pulseCooldown).toBe(4.75);
  expect(game.notice).toMatchObject({ speaker: 'Near miss' });
  for (let i = 0; i < 6; i++) pass();
  expect(p.pulseCooldown).toBe(4);
  expect(p.water).toBe(92);
  expect(p.hp).toBe(77);
  p.pulseCooldown = 0;
  pass();
  expect(p.pulseCooldown).toBe(0);
  fight.step(STEP, { ...idle, pulse: true });
  pass();
  expect(p.pulseCooldown).toBe(4.75);
  p.pulseCooldown = 0.1;
  pass();
  expect(p.pulseCooldown).toBe(0);
});
