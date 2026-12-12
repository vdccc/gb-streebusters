import { expect, test } from 'bun:test';
import { Fight } from './fight';
import { Game, STEP } from './game';
import { cellAt } from './world';

const idle = { x: 0, z: 0, aim: { x: -3.5, z: -0.5 }, spray: false, burst: false, pulse: false };
const trigger = { ...idle, pulse: true };

function setup() {
  const game = new Game(true, 23, false);
  const fight = new Fight(game);
  const player = game.player;
  Object.assign(player, {
    x: 0.5,
    z: -0.5,
    aim: { ...idle.aim },
    pulseMode: 'counterjet',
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

test('Counterjet sweeps an imminent contact before damage, with no radial pulse or free resources', () => {
  const { game, player, fight, bolt } = setup();
  bolt(-0.02);
  fight.step(STEP, trigger);
  expect(fight.threats.bolts).toHaveLength(0);
  expect(player.hp).toBe(79);
  expect(player.hurt).toBe(0);
  expect(player.water).toBe(22);
  expect(player.pulseCooldown).toBe(5);
  expect(game.liters).toBe(8);
  expect(game.events.filter((e) => e.kind === 'counterjet')).toHaveLength(5);
  expect(game.events.some((e) => e.kind === 'pulse')).toBe(false);
  bolt(1.02, player.z, -1);
  fight.step(STEP, trigger);
  expect(player.hp).toBeLessThan(79);
  expect(player.water).toBe(22);
});

test('one shared budget of three across ticks, nearest incoming bolts first', () => {
  const { fight, bolt } = setup();
  bolt(-2);
  fight.step(STEP, trigger);
  const far = bolt(-2.6);
  bolt(-1);
  bolt(-0.02);
  fight.step(STEP, idle);
  expect(fight.threats.bolts).toEqual([far]);
  fight.step(STEP, idle);
  expect(fight.threats.bolts).toEqual([far]);
});

test('side, departing, distant and screened bolts survive; fan stops at cover', () => {
  const { game, fight, bolt } = setup();
  const wall = cellAt(-1.5, -0.5);
  game.map.tiles[wall].solid = true;
  const screened = bolt(-2.5);
  const departing = bolt(-0.4, -0.5, -1);
  const side = bolt(0.5, 0.5, 0, -1);
  const distant = bolt(-4);
  fight.step(STEP, trigger);
  expect(fight.threats.bolts).toEqual([screened, departing, side, distant]);
  const center = game.events.find((e) => e.kind === 'counterjet' && Math.abs(e.at.z + 0.5) < 1e-6);
  expect(center!.at.x).toBeGreaterThan(-1);
});

test('guard expires after 0.2s or on wave clear; cooldown, insufficient water and regular pulse never sweep', () => {
  for (const reason of ['time', 'clear', 'cooldown', 'dry', 'normal']) {
    const { fight, bolt, player, game } = setup();
    if (reason === 'time' || reason === 'clear') {
      fight.step(STEP, trigger);
      if (reason === 'clear') fight.clear();
      else for (let i = 1; i < Math.round(0.2 / STEP); i++) fight.step(STEP, idle);
    }
    if (reason === 'cooldown') player.pulseCooldown = 1;
    if (reason === 'dry') player.water = 7;
    if (reason === 'normal') delete player.pulseMode;
    bolt(-0.02);
    fight.step(STEP, trigger);
    expect(player.hp).toBeLessThan(79);
    if (reason === 'normal') expect(game.events.some((e) => e.kind === 'pulse')).toBe(true);
    if (reason === 'dry' || reason === 'cooldown') expect(game.liters).toBe(0);
  }
});
