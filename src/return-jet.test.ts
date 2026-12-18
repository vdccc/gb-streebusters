import { expect, test } from 'bun:test';
import { BURST_LITERS, Fight } from './fight';
import { Game, STEP } from './game';
import { threatPattern } from './threats';
import { cellAt } from './world';

const idle = { x: 0, z: 0, aim: { x: -3.5, z: -0.5 }, spray: false, burst: false, pulse: false };
const trigger = { ...idle, burst: true };

function setup() {
  const game = new Game(true, 23, false);
  const fight = new Fight(game);
  game.survivors.returnJet = true;
  const player = game.player;
  Object.assign(player, {
    x: 0.5,
    z: -0.5,
    aim: { ...idle.aim },
    water: 30,
    hp: 79,
    hurt: 0,
  });
  function bolt(x: number, z = player.z, dx = 1, dz = 0) {
    const body = { x, z, dx, dz, speed: 9, damage: 10, remaining: 8, pass: 'new' as const };
    fight.threats.bolts.push(body);
    return body;
  }
  return { game, player, fight, bolt };
}

test('Return to Sender reverses each intercepted bolt rather than retargeting it along aim', () => {
  const { fight, game, bolt, player } = setup();

  const angled = bolt(-0.02, -0.5, 0.8, 0.6);
  fight.step(STEP, trigger);
  expect(angled.dx).toBe(-0.8);
  expect(angled.dz).toBe(-0.6);
  expect(angled.z).toBeCloseTo(-0.5 - STEP * 9 * 0.6);
  bolt(-1);
  bolt(-2);
  const fourth = bolt(-2.6);
  fight.step(STEP, idle);
  expect(fight.threats.bolts.filter((b) => b.returned)).toHaveLength(3);
  expect(fourth.dx).toBe(1);
  expect(player.hp).toBe(79);
  expect(game.liters).toBe(BURST_LITERS);
});

test('returned bolts ignore the player, cannot be caught twice, and reset on pool reuse', () => {
  const { fight, game, bolt, player } = setup();

  const shot = bolt(-0.2);
  fight.step(STEP, trigger);
  player.x = shot.x - 0.15;
  const rack = fight.threats;
  rack.startCounterjet(1, 0);
  rack.sweepCounterjet(STEP, player, game.blocked, game.events, true);
  expect(shot.dx).toBe(-1);
  const fail = () => {
    throw new Error('friendly bolt hit or grazed the player');
  };
  rack.step(STEP, player, game.blocked, fail, fail);
  rack.clear();
  const pattern = threatPattern('developer', 6)!;
  const fan = rack.arm(1, { x: player.x - 1, z: player.z }, player, pattern, game.blocked)!;
  rack.fire(1, fan, pattern);
  expect(rack.bolts[0]).toBe(shot);
  expect(rack.bolts[0].returned).toBe(false);
  let damage = 0;
  rack.step(0.2, player, game.blocked, (d) => {
    damage += d;
  });
  expect(damage).toBe(pattern.damage);
});

test('Return to Sender travels back to the first live bot, stopping at solid cover', () => {
  for (const screened of [false, true]) {
    const { fight, game, bolt, player } = setup();

    const shot = bolt(-0.05);
    shot.remaining = 0.08;
    fight.step(STEP, trigger);
    expect(fight.threats.bolts).toHaveLength(1);
    if (screened) game.map.tiles[cellAt(-1.5, player.z)].solid = true;
    for (const x of [-3.7, -2.6]) fight['spawn']('dozer', { x, z: player.z });
    const [far, near] = fight.enemies;
    Object.assign(far, { x: -3.7, z: player.z, hp: 92 });
    Object.assign(near, { x: -2.6, z: player.z, hp: 92 });
    fight.step(0.5, idle);
    expect(fight.threats.bolts).toHaveLength(0);
    expect(far.hp).toBe(92);
    expect(near.hp).toBe(screened ? 92 : 82);
    expect(player.hp).toBe(79);
  }
});

test('Return to Sender does not extend the guard or catch shots behind cover', () => {
  const { fight, game, bolt, player } = setup();
  game.map.tiles[cellAt(-1.5, player.z)].solid = true;
  const hidden = bolt(-2.6);
  fight.step(STEP, trigger);
  expect(hidden.dx).toBe(1);
  for (let i = 1; i < Math.round(0.2 / STEP); i++) fight.step(STEP, idle);
  bolt(-0.02);
  fight.step(STEP, idle);
  expect(player.hp).toBeLessThan(79);
});
