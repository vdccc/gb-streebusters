import { expect, test } from 'bun:test';
import { UNITS } from './content';
import { BURST_LITERS, BURST_SECONDS, Fight } from './fight';
import { Game, STEP } from './game';
import { cellAt } from './world';

const idle = { x: 0, z: 0, aim: { x: -3.5, z: -0.5 }, spray: false, burst: false, pulse: false };
const trigger = { ...idle, releaseBurst: true };
const held = { ...idle, burst: true };

function setup() {
  const game = new Game(true, 23, false);
  const fight = new Fight(game);
  const player = game.player;
  Object.assign(player, {
    x: 0.5,
    z: -0.5,
    aim: { ...idle.aim },
    water: 30,
    hp: 79,
    hurt: 0,
  });
  function charge() {
    for (let i = 0; i < Math.ceil(BURST_SECONDS / STEP); i++) fight.step(STEP, held);
    expect(player.burstCharge).toBe(1);
  }
  function bolt(x: number, z = player.z, dx = 1, dz = 0) {
    const body = { x, z, dx, dz, speed: 9, damage: 10, remaining: 8, pass: 'new' as const };
    fight.threats.bolts.push(body);
    return body;
  }
  return { game, player, fight, bolt, charge };
}

test('charged right-click deflects a near contact before damage without spending Pulse', () => {
  const { game, player, fight, bolt, charge } = setup();
  charge();
  bolt(-0.02);
  fight.step(STEP, trigger);
  expect(fight.threats.bolts).toHaveLength(0);
  expect(player.hp).toBe(79);
  expect(player.hurt).toBe(0);
  expect(player.water).toBe(30 - BURST_LITERS);
  expect(player.pulseCooldown).toBe(0);
  expect(game.liters).toBe(BURST_LITERS);
  expect(game.events.filter((e) => e.kind === 'counterjet')).toHaveLength(5);
  expect(game.events.some((e) => e.kind === 'pulse')).toBe(false);
  bolt(1.02, player.z, -1);
  fight.step(STEP, { ...idle, pulse: true });
  expect(player.hp).toBeLessThan(79);
  expect(player.water).toBe(30 - BURST_LITERS - 8);
  expect(game.events.some((e) => e.kind === 'pulse')).toBe(true);
});

test('one shared budget of three across ticks, nearest incoming bolts first', () => {
  const { fight, bolt, charge } = setup();
  charge();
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
  const { game, fight, bolt, charge } = setup();
  charge();
  game.map.tiles[cellAt(-1.5, -0.5)].solid = true;
  const screened = bolt(-2.5);
  const departing = bolt(-0.4, -0.5, -1);
  const side = bolt(0.5, 0.5, 0, -1);
  const distant = bolt(-5);
  fight.step(STEP, trigger);
  expect(fight.threats.bolts).toEqual([screened, departing, side, distant]);
  const center = game.events.find((e) => e.kind === 'counterjet' && Math.abs(e.at.z + 0.5) < 1e-6);
  expect(center!.at.x).toBeGreaterThan(-1);
});

test('guard expires after 0.2s or on wave clear; dry and early releases never deflect', () => {
  for (const reason of ['time', 'clear', 'dry', 'early']) {
    const { fight, bolt, player, game, charge } = setup();
    if (reason !== 'early') charge();
    if (reason === 'time' || reason === 'clear') {
      fight.step(STEP, trigger);
      if (reason === 'clear') fight.clear();
      else for (let i = 1; i < Math.round(0.2 / STEP); i++) fight.step(STEP, idle);
    }
    if (reason === 'dry') player.water = BURST_LITERS - 1;
    bolt(-0.02);
    fight.step(STEP, trigger);
    expect(player.hp).toBeLessThan(79);
    if (reason === 'dry' || reason === 'early') expect(game.liters).toBe(0);
  }
});

test('right-click increases shove by 50% at one and three tiles without changing damage', () => {
  const game = new Game(true, 67, false);
  game.skip();
  for (let n = 0; n < 300 && !game.enemies.length; n++) game.step(STEP, idle);
  const template = game.enemies[0];
  expect(template).toBeDefined();
  const { fight, player, charge, game: street } = setup();
  for (const tile of street.map.tiles) tile.solid = false;
  charge();
  const bots = [
    { x: -0.5, z: -0.5 }, // 1 tile, in the fan
    { x: -2.5, z: -0.5 }, // 3 tiles, still gets thrown back
    { x: -4.5, z: -0.5 }, // At the range limit
    { x: 0.5, z: 1 }, // To the side
    { x: 1.5, z: -0.5 }, // Behind the player
  ].map((at, i) => ({
    ...template,
    ...at,
    kind: 'dozer' as const,
    id: 100 + i,
    hp: 92,
    vx: 0,
    vz: 0,
  }));
  fight.enemies.push(...bots);
  fight.step(0, trigger);
  const [near, far, ...misses] = bots;
  expect(92 - near.hp).toBeCloseTo(17.6);
  expect(92 - far.hp).toBeCloseTo(8.8);
  expect(-near.vx * UNITS.dozer.mass).toBeCloseTo(19.84 * 1.5, 8);
  expect(-far.vx * UNITS.dozer.mass).toBeCloseTo(15.68 * 1.5, 8);
  expect(misses.every((bot) => bot.hp === 92 && bot.vx === 0)).toBe(true);
  expect(player.water).toBe(30 - BURST_LITERS);
});

test('right-click never soaks or shoves a host behind solid cover', () => {
  const { game, fight, player, charge } = setup();
  const blocked = cellAt(player.x - 1, player.z);
  game.map.tiles[blocked].solid = true;
  charge();
  const live = new Game(true, 67, false);
  live.skip();
  for (let n = 0; n < 300 && !live.enemies.length; n++) live.step(STEP, idle);
  const bot = { ...live.enemies[0], x: -2.5, z: player.z, hp: 92, vx: 0, vz: 0 };
  fight.enemies.push(bot);
  fight.step(0, trigger);
  expect(bot.hp).toBe(92);
  expect(bot.vx).toBe(0);
});

test('Counterjet damage, deflection and visible fan agree at both 43.2° edges', () => {
  const live = new Game(true, 67, false);
  live.skip();
  for (let n = 0; n < 300 && !live.enemies.length; n++) live.step(STEP, idle);
  const { game, player, fight, bolt, charge } = setup();
  charge();
  const targets = [-43.3, -43.1, 43.1, 43.3].map((degrees, id) => {
    const angle = (degrees * Math.PI) / 180;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const x = player.x - 2 * dx;
    const z = player.z - 2 * dz;
    const bot = { ...live.enemies[0], id, x, z, hp: 92, vx: 0, vz: 0 };
    fight.enemies.push(bot);
    return { bot, shot: bolt(x, z, dx, dz), inside: Math.abs(degrees) < 43.2 };
  });
  fight.step(0, trigger);
  for (const { bot, shot, inside } of targets) {
    expect(92 - bot.hp).toBeCloseTo(inside ? 13.2 : 0);
    expect(fight.threats.bolts.includes(shot)).toBe(!inside);
  }
  const angles = game.events
    .filter((e) => e.kind === 'counterjet')
    .map(({ at }) => (Math.atan2(player.z - at.z, player.x - at.x) * 180) / Math.PI);
  expect(Math.min(...angles)).toBeCloseTo(-43.2, 8);
  expect(Math.max(...angles)).toBeCloseTo(43.2, 8);
});
