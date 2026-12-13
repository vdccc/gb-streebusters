import { expect, test } from 'bun:test';
import { UNITS } from './content';
import { BURST_LITERS, BURST_SECONDS, Fight } from './fight';
import { Game, STEP } from './game';
import { cellAt, distance } from './world';
import { CounterjetFan } from './view-counterjet';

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
  expect(game.events.filter((e) => e.kind === 'counterjet')).toHaveLength(1);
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
  expect(center!.at.x).toBeCloseTo(-1); // Exact near edge of the blocking tile.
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

test('right-click keeps the boosted shove at one and three tiles but only damages inside three', () => {
  const game = new Game(true, 67, false);
  game.skip();
  for (let n = 0; n < 300 && !game.enemies.length; n++) game.step(STEP, idle);
  const template = game.enemies[0];
  expect(template).toBeDefined();
  const { fight, player, charge, game: street } = setup();
  for (const tile of street.map.tiles) tile.solid = false;
  charge();
  const bots: Fight['enemies'] = [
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
  expect(far.hp).toBe(92);
  expect(far.wet).toBe(0);
  expect(far.directHit).toBeUndefined();
  expect(-near.vx * UNITS.dozer.mass).toBeCloseTo(29.76 * 1.5, 8);
  expect(-far.vx * UNITS.dozer.mass).toBeCloseTo(23.52 * 1.5, 8);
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

test('the wider fan catches both flanks without widening the 43.2° projectile guard', () => {
  const live = new Game(true, 67, false);
  live.skip();
  for (let n = 0; n < 300 && !live.enemies.length; n++) live.step(STEP, idle);
  const { player, fight, bolt, charge } = setup();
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
    expect(92 - bot.hp).toBeCloseTo(13.2);
    expect(fight.threats.bolts.includes(shot)).toBe(!inside);
  }
});

test('Counterjet has a flat mouth, a tapering core, and a shove-only outer zone', () => {
  const { game, player, fight, charge } = setup();
  fight.begin(11);
  for (let n = 0; n < 300 && !fight.enemies.length; n++) fight.step(STEP, idle);
  const template = fight.enemies[0];
  fight.clear();
  charge();
  const add = (forward: number, side: number) => {
    const bot = {
      ...template,
      id: 100 + fight.enemies.length,
      x: player.x - forward,
      z: player.z + side,
      vx: 0,
      vz: 0,
      hp: 92,
      wet: 0,
    };
    fight.enemies.push(bot);
    return bot;
  };
  const flanks = [add(0.4, -0.9), add(0.4, 0.9), add(0, 0.99)];
  const taper = add(2.5, 0);
  const outer = [add(2.75, 2.75), add(4.9, 0)];
  const misses = [add(-0.01, 0.8), add(0, 1.01), add(0.4, 1.4), add(4, 3.1)];
  fight.step(0, trigger);
  for (const bot of flanks) {
    expect(bot.hp).toBeLessThan(92);
    expect(bot.wet).toBe(1);
    expect(Math.abs(bot.vz)).toBeGreaterThan(0);
  }
  expect(92 - taper.hp).toBeCloseTo(5.5);
  for (const bot of outer) {
    expect(bot.hp).toBe(92);
    expect(bot.vx).toBeLessThan(0);
    expect(bot.wet).toBe(0);
    expect(bot.directHit).toBeUndefined();
  }
  for (const bot of misses) expect(bot).toMatchObject({ hp: 92, vx: 0, vz: 0, wet: 0 });
  const event = game.events.find((e) => e.kind === 'counterjet')!;
  const fan = event.fan!;
  expect(fan[0].x).toBeCloseTo(player.x);
  expect(fan.at(-1)!.x).toBeCloseTo(player.x);
  expect(distance(fan[0], fan.at(-1)!)).toBeCloseTo(2);
  expect(distance(player, event.at)).toBeCloseTo(5);
  expect(distance(player, game.events.find((e) => e.kind === 'burst')!.at)).toBeCloseTo(3);
  const sheet = new CounterjetFan();
  sheet.show(player, fan, false);
  const pos = sheet.mesh.geometry.getAttribute('position');
  expect(pos.count).toBe(3 * (fan.length - 1));
  expect(pos.getZ(1)).toBeCloseTo(1);
  expect(pos.getZ(pos.count - 1)).toBeCloseTo(-1);
  sheet.draw(0.31);
  expect(sheet.mesh.visible).toBe(false);
  sheet.show(player, fan, true);
  expect(sheet.mesh.material.uniforms.fade.value).toBeLessThan(1);
});

test('a wall across the mouth clips both the shoulder and outer pressure fan', () => {
  const { game, player, fight, charge } = setup();
  for (let x = -5; x <= 0; x++) game.map.tiles[cellAt(x + 0.5, 0.5)].solid = true;
  charge();
  fight.step(0, trigger);
  const event = game.events.find((e) => e.kind === 'counterjet')!;
  expect(event.fan!.every((point) => point.z <= 0.00001)).toBe(true);
  expect(event.fan!.some((point) => point.z < player.z - 3)).toBe(true);
  expect(distance(player, event.at)).toBeCloseTo(5);
});
