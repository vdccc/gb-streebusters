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
    const body = { x, z, dx, dz, speed: 9, mass: 0.1, damage: 10, remaining: 8, pass: 'new' as const };
    fight.threats.bolts.push(body);
    return body;
  }
  return { game, player, fight, bolt };
}

test('Return to Sender reverses each intercepted bolt rather than retargeting it along aim', () => {
  const { fight, game, bolt, player } = setup();

  player.pulseCooldown = 3;
  const angled = bolt(-0.02, -0.5, 0.8, 0.6);
  fight.step(STEP, trigger);
  expect(angled.dx).toBe(-0.8);
  expect(angled.dz).toBe(-0.6);
  expect(angled.z).toBeCloseTo(-0.5 - STEP * 9 * 0.6);
  bolt(-1);
  bolt(-2);
  const fourth = bolt(-2.6);
  fight.step(STEP, idle);
  expect(fight.threats.bolts.filter((b) => b.returned)).toHaveLength(1);
  fight.step(STEP, idle);
  fight.step(STEP, idle);
  expect(fight.threats.bolts.filter((b) => b.returned)).toHaveLength(3);
  expect(player.pulseCooldown).toBe(2.5);
  expect(game.events.filter((e) => e.kind === 'perfect')).toHaveLength(1);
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
  expect(rack.sweepCounterjet(STEP, player, game.blocked, game.events, true)).toBe(0);
  expect(rack.perfectThisStep).toBe(false);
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

test('a reversed Dozer ray survives a planter clear and wets its owner at the outer edge', () => {
  const { fight, game, player } = setup();
  fight['spawn']('dozer', idle.aim);
  const shooter = fight.enemies[0];
  const rack = fight.threats;
  const pattern = threatPattern('dozer', 2)!;
  const fan = rack.arm(shooter.id, shooter, player, pattern, game.blocked)!;
  for (const ray of fan.rays) if (ray.dz !== 0) ray.length = 0;
  rack.fire(shooter.id, fan, pattern);
  rack.step(0.3, player, game.blocked, () => {
    throw Error('shot reached player before guard');
  });
  const shot = rack.bolts[0];
  expect(shot.crossfire).toBe(true);
  expect(shot.ownerId).toBe(shooter.id);

  // Keep the hull outside the burst core, but inside the return's extra 0.13 tile.
  Object.assign(shooter, { z: player.z + 0.7, stun: 1 });
  fight.step(STEP, trigger);
  expect(shot.returned).toBe(false);
  fight.step(STEP, idle);
  expect(shot.returned).toBe(true);
  rack.clearNear(shot, 2.5);
  expect(rack.bolts).toHaveLength(1);
  fight.step(0.35, idle);
  expect(rack.bolts).toHaveLength(0);
  expect(shooter.hp).toBe(shooter.capacity - pattern.damage);
  expect(shooter.soak).toBeGreaterThan(0);
  expect(shooter.wet).toBe(0);
  expect(shooter.directHit).toBeGreaterThan(0);
  expect(game.events.some((e) => e.kind === 'clack')).toBe(false);
  expect(player.hp).toBe(79);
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
