import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { ThreatRack, threatPattern } from './threats';
import { cellAt } from './world';

const open = () => false;
const idle = { x: 0, z: 0, aim: { x: 5, z: 0 }, spray: false, burst: false, pulse: false };

function shoot(rack: ThreatRack, x = -2, z = 0, target = idle.aim) {
  const pattern = threatPattern('developer', 6)!;
  const fan = rack.arm(1, { x, z }, target, pattern, open)!;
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
  const pass = () => {
    fight.threats.clear();
    shoot(fight.threats, -0.05);
    fight.step(STEP, idle);
  };
  fight.step(STEP, { ...idle, pulse: true });
  pass();
  expect(p.pulseCooldown).toBe(5);
  expect(game.events.some((event) => event.kind === 'graze')).toBe(false);
  p.gliding = true;
  pass();
  expect(p.pulseCooldown).toBe(4.75);
  expect(game.notice).toBeNull();
  expect(game.events.find((event) => event.kind === 'graze')?.strength).toBe(0.25);
  for (let i = 0; i < 6; i++) pass();
  expect(p.pulseCooldown).toBe(4);
  expect(game.events.filter((event) => event.kind === 'graze')).toHaveLength(4);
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

test('perfect guard and Near Miss share one second per Pulse in either order', () => {
  for (const guardFirst of [true, false]) {
    const game = new Game(false, 67, false);
    game.skip();
    const fight = new Fight(game);
    const player = game.player;
    Object.assign(player, { x: 0, z: 0.6, gliding: true, water: 100, aim: idle.aim });
    const graze = () => {
      shoot(fight.threats, -0.05);
      fight.step(STEP, idle);
      fight.threats.clear();
    };
    fight.step(STEP, { ...idle, pulse: true });
    if (!guardFirst) for (let i = 0; i < 3; i++) graze();

    const rack = fight.threats;
    shoot(rack, 1, player.z, player);
    fight.step(STEP, { ...idle, burst: true });
    expect(player.pulseCooldown).toBe(guardFirst ? 5 : 4.25);
    fight.step(STEP, idle);
    expect(player.pulseCooldown).toBe(guardFirst ? 4.5 : 4);
    rack.clear();
    for (let i = 0; i < 4; i++) graze();
    expect(player.pulseCooldown).toBe(4);
    player.pulseCooldown = 0;
    fight.step(STEP, { ...idle, pulse: true });
    graze();
    expect(player.pulseCooldown).toBe(4.75);
  }
});

function dodgeLane() {
  const game = new Game(false, 67, false);
  game.skip();
  for (const tile of game.map.tiles) tile.solid = false;
  const p = game.player;
  Object.assign(p, { x: 0, z: 0.6, gliding: true });
  p.glideVelocity.x = 10;
  const rack = game['fight'].threats;
  function pass() {
    rack.clear();
    shoot(rack, p.x + 0.35); // Cross the mech's post-movement x by 0.13 tile this tick.
    game.step(STEP, idle);
  }
  return { game, p, rack, pass };
}

test.each([
  [7, 0.5],
  [8, 0.25],
] as const)('a closest pass at dash age %i ticks saves %f s of Pulse', (age, saved) => {
  const { game, p, pass } = dodgeLane();
  game.step(STEP, { ...idle, dash: true, pulse: true });
  for (let i = 1; i < age; i++) game.step(STEP, idle);
  pass();
  expect(p.pulseCooldown).toBeCloseTo(5 - age * STEP - saved);
  expect(p.dodgeFlash > 0).toBe(age === 7);
  expect(game.events.some((event) => event.kind === 'dodge')).toBe(age === 7);
});

test('only the first dash graze is perfect and the combined credit still caps at one second', () => {
  const { game, p, pass } = dodgeLane();
  game.step(STEP, { ...idle, dash: true, pulse: true });
  for (const [i, credit] of [0.5, 0.75, 1, 1].entries()) {
    pass();
    expect(p.pulseCooldown).toBeCloseTo(5 - (i + 1) * STEP - credit);
  }
  expect(game.events.filter((event) => event.kind === 'dodge')).toHaveLength(1);
});

test('a perfect dodge while Pulse is ready cannot be banked or repeated after casting', () => {
  const { game, p, pass } = dodgeLane();
  game.step(STEP, { ...idle, dash: true });
  pass();
  game.step(STEP, { ...idle, pulse: true });
  expect(p.pulseCooldown).toBe(5);
  pass();
  expect(p.pulseCooldown).toBeCloseTo(5 - STEP - 0.25);
});

test('a wall corner between bolt and mech blocks a dodge, not the next clear pass', () => {
  const { game, p, rack } = dodgeLane();
  Object.assign(p, { x: 0.2, z: 0.3 });
  game.map.tiles[cellAt(0.5, -0.5)].solid = true;
  // The bolt passes (1.05, -0.15); the segment to (0.6, 0.3) cuts the blocked cell.
  shoot(rack, 1.01, -0.19, { x: 2.01, z: 0.81 });
  game.step(STEP, { ...idle, pulse: true, dash: true });
  expect(p.pulseCooldown).toBe(5);
  expect(p.dodgeFlash).toBe(0);
  rack.clear();
  shoot(rack, 0.95, 0.9, { x: 5, z: 0.9 });
  game.step(STEP, idle);
  expect(p.pulseCooldown).toBeCloseTo(4.5 - STEP);
});

test('a direct hit still hurts during a dash and grants no graze credit', () => {
  const { game, p, rack } = dodgeLane();
  const hp = p.hp;
  shoot(rack, 0.35, p.z, { x: 5, z: p.z });
  game.step(STEP, { ...idle, dash: true, pulse: true });
  expect(p.dashTime).toBeGreaterThan(0);
  expect(p.hp).toBeLessThan(hp);
  expect(p.pulseCooldown).toBe(5);
  expect(p.dodgeFlash).toBe(0);
});
