import { expect, test } from 'bun:test';
import { UNITS } from './content';
import { JET_RANGE } from './counterjet';
import { BURST_LITERS, Fight } from './fight';
import { JET_SPEED } from './flight';
import { Game, STEP } from './game';
import { cellAt, distance } from './world';
import { CounterjetFan } from './view-counterjet';

const idle = { x: 0, z: 0, aim: { x: -3.5, z: -0.5 }, spray: false, burst: false, pulse: false };
const trigger = { ...idle, burst: true };

// Keep targets fixed: movement, drag and separation would change the sampled impulses.
function advanceJet(fight: Fight, first = 0, end = Math.ceil(JET_RANGE / (JET_SPEED * STEP))) {
  for (let tick = first; tick < end; tick++) fight.practiceHose(STEP, idle);
}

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
  function bolt(x: number, z = player.z, dx = 1, dz = 0) {
    const body = { x, z, dx, dz, speed: 9, mass: 0.1, damage: 10, remaining: 8, pass: 'new' as const };
    fight.threats.bolts.push(body);
    return body;
  }
  return { game, player, fight, bolt };
}

test('instant right-click deflects a near contact before damage without spending Pulse', () => {
  const { game, player, fight, bolt } = setup();
  bolt(-0.02);
  fight.step(STEP, trigger);
  expect(fight.threats.bolts).toHaveLength(0);
  expect(player.hp).toBe(79);
  expect(player.hurt).toBe(0);
  expect(player.water).toBe(30 - BURST_LITERS);
  expect(player.pulseCooldown).toBe(0);
  expect(game.events.some((e) => e.kind === 'perfect')).toBe(false);
  expect(game.liters).toBe(BURST_LITERS);
  expect(game.events.filter((e) => e.kind === 'counterjet')).toHaveLength(1);
  expect(game.events.some((e) => e.kind === 'pulse')).toBe(false);
  bolt(1.02, player.z, -1);
  bolt(-0.2); // A perfect catch while Pulse was ready already spent this cast's window.
  fight.step(STEP, { ...idle, pulse: true });
  expect(player.hp).toBeLessThan(79);
  expect(player.water).toBe(30 - BURST_LITERS - 8);
  expect(game.events.some((e) => e.kind === 'pulse')).toBe(true);
  expect(player.pulseCooldown).toBe(5);
  expect(game.events.some((e) => e.kind === 'perfect')).toBe(false);
});

test.each([false, true])('Bank stores catches even with Pulse ready (return=%s)', (returnJet) => {
  const { game, player, fight, bolt } = setup();
  const kit = game.survivors;
  kit.capacitor = true;
  kit.returnJet = returnJet;
  player.water = 60;
  bolt(-0.2);
  bolt(-2);
  fight.step(STEP, trigger);
  expect(kit.capacitorCharge).toBe(1);
  for (let tick = 2; tick <= 4; tick++) fight.step(STEP, idle);
  expect(kit.capacitorCharge).toBe(2);
  expect(player.pulseCooldown).toBe(0);
  expect(fight.threats.bolts.filter((b) => b.returned)).toHaveLength(returnJet ? 2 : 0);
  for (let tick = 5; tick <= 6; tick++) fight.step(STEP, idle);
  expect(kit.capacitorCharge).toBe(2);

  bolt(-1.5);
  fight.step(STEP, idle);
  expect(kit.capacitorCharge).toBe(3);
  for (let i = 0; i < 75; i++) fight.step(STEP, idle);
  bolt(-0.3);
  fight.step(STEP, trigger);
  fight.step(STEP, idle);
  expect(game.liters).toBe(2 * BURST_LITERS);
  expect(player.hp).toBe(79);
  expect(kit.capacitorCharge).toBe(3);
});

test('a paid miss, an uninstalled Bank and a dry guard each store nothing', () => {
  const { game, fight, bolt, player } = setup();
  bolt(-0.3);
  fight.step(STEP, trigger);
  expect(fight.threats.bolts).toHaveLength(1);
  fight.step(STEP, idle);
  expect(fight.threats.bolts).toHaveLength(0);
  expect(game.survivors.capacitorCharge).toBe(0);
  game.survivors.capacitor = true;
  player.water = BURST_LITERS;
  for (let i = 0; i < 75; i++) fight.step(STEP, idle);
  fight.step(STEP, trigger);
  expect(player.water).toBe(0);
  expect(game.survivors.capacitorCharge).toBe(0);
  for (let i = 0; i < 75; i++) fight.step(STEP, idle);
  bolt(-0.02);
  fight.step(STEP, trigger);
  expect(player.hp).toBeLessThan(79);
  expect(game.survivors.capacitorCharge).toBe(0);
});

test.each([
  [0, 1, 0.5],
  [0.079, 1.5, 0.5],
  [0.08, 1.49, 0],
  [0.081, 1.49, 0],
  [0.079, 1.51, 0],
])('guard age %f and distance %f refund %f seconds once', (age, d, refund) => {
  const { fight, player, bolt, game } = setup();
  player.pulseCooldown = 3;
  fight.step(age, trigger);
  bolt(player.x - d);
  bolt(player.x - d);
  fight.step(STEP, idle);
  bolt(player.x - d);
  fight.step(STEP, idle);
  expect(fight.threats.bolts).toHaveLength(0);
  expect(player.pulseCooldown).toBe(3 - refund);
  expect(player.perfectFlash > 0).toBe(!!refund);
  expect(game.events.filter((e) => e.kind === 'perfect')).toHaveLength(Number(!!refund));
});

test('only a fresh paid cast can earn another perfect and never more than the remaining cooldown', () => {
  const { fight, player, bolt, game } = setup();
  player.water = 60;
  player.pulseCooldown = 0.6;
  bolt(-0.3);
  fight.step(STEP, trigger);
  expect(player.pulseCooldown).toBe(0.6);
  fight.step(STEP, idle);
  expect(player.pulseCooldown).toBeCloseTo(0.1);
  fight.step(0.25, idle);
  bolt(-0.02);
  fight.step(STEP, trigger);
  expect(player.pulseCooldown).toBeCloseTo(0.1);
  expect(player.hp).toBeLessThan(79);
  fight.step(1, idle);
  bolt(-0.3);
  fight.step(STEP, trigger);
  expect(player.pulseCooldown).toBeCloseTo(0.1);
  fight.step(STEP, idle);
  expect(player.pulseCooldown).toBe(0);
  expect(game.events.filter((e) => e.kind === 'perfect')).toHaveLength(2);
});

test('screened and departing shots at close range cannot earn or consume the perfect catch', () => {
  const { fight, player, bolt, game } = setup();
  player.pulseCooldown = 3;
  game.map.tiles[cellAt(-0.5, player.z)].solid = true;
  bolt(-0.6);
  bolt(0.25, player.z, -1);
  fight.step(STEP, trigger);
  expect(player.pulseCooldown).toBe(3);
  bolt(0.01);
  fight.step(STEP, idle);
  expect(player.pulseCooldown).toBe(2.5);
});

test('one shared budget of three across ticks, nearest incoming bolts first', () => {
  const { fight, bolt } = setup();
  bolt(-2);
  fight.step(STEP, trigger);
  expect(fight.threats.bolts).toHaveLength(1);
  const far = bolt(-2.6);
  bolt(-1);
  bolt(-0.02);
  fight.step(STEP, idle);
  expect(fight.threats.bolts).toHaveLength(3);
  fight.step(STEP, idle);
  expect(fight.threats.bolts).toHaveLength(2);
  fight.step(STEP, idle);
  expect(fight.threats.bolts).toEqual([far]);
  fight.step(STEP, idle);
  expect(fight.threats.bolts).toEqual([far]);
});

test('side, departing, distant and screened bolts survive; fan stops at cover', () => {
  const { game, fight, bolt } = setup();
  game.map.tiles[cellAt(-1.5, -0.5)].solid = true;
  const screened = bolt(-2.5);
  const departing = bolt(-0.4, -0.5, -1);
  const side = bolt(0.5, 0.5, 0, -1);
  const distant = bolt(-5);
  fight.step(STEP, trigger);
  expect(fight.threats.bolts).toEqual([screened, departing, side, distant]);
  const fan = game.events.find((e) => e.kind === 'counterjet')!.fan!;
  expect(fan[Math.floor(fan.length / 2)].x).toBeCloseTo(-1);
});

test('guard expires after 0.2s or on wave clear; dry and idle input never deflect', () => {
  for (const reason of ['time', 'clear', 'dry', 'idle']) {
    const { fight, bolt, player, game } = setup();
    player.pulseCooldown = 3;
    if (reason === 'time' || reason === 'clear') {
      fight.step(STEP, trigger);
      if (reason === 'clear') fight.clear();
      else for (let i = 1; i < Math.round(0.2 / STEP); i++) fight.step(STEP, idle);
    }
    if (reason === 'dry') player.water = BURST_LITERS - 1;
    bolt(-0.02);
    fight.step(STEP, reason === 'dry' ? trigger : idle);
    expect(player.hp).toBeLessThan(79);
    expect(player.pulseCooldown).toBe(3);
    if (reason === 'dry' || reason === 'idle') expect(game.liters).toBe(0);
  }
});

test('right-click keeps the boosted shove at one and three tiles but only damages inside three', () => {
  const game = new Game(true, 67, false);
  game.skip();
  for (let n = 0; n < 300 && !game.enemies.length; n++) game.step(STEP, idle);
  const template = game.enemies[0];
  expect(template).toBeDefined();
  const { fight, player, game: street } = setup();
  for (const tile of street.map.tiles) tile.solid = false;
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
  const nearTick = Math.ceil(1 / (JET_SPEED * STEP));
  const farTick = Math.ceil(3 / (JET_SPEED * STEP));

  advanceJet(fight, 0, nearTick - 1);
  expect(near).toMatchObject({ hp: 92, vx: 0, wet: 0 });
  advanceJet(fight, nearTick - 1, nearTick);
  expect(92 - near.hp).toBeCloseTo(17.6);
  expect(-near.vx * UNITS.dozer.mass).toBeCloseTo(29.76 * 1.5, 8);

  advanceJet(fight, nearTick, farTick - 1);
  expect(far.vx).toBe(0);
  advanceJet(fight, farTick - 1, farTick);
  expect(-far.vx * UNITS.dozer.mass).toBeCloseTo(23.52 * 1.5, 8);

  advanceJet(fight, farTick);
  expect(far.hp).toBe(92);
  expect(far.wet).toBe(0);
  expect(far.directHit).toBeUndefined();
  expect(-near.vx * UNITS.dozer.mass).toBeCloseTo(29.76 * 1.5, 8);
  expect(-far.vx * UNITS.dozer.mass).toBeCloseTo(23.52 * 1.5, 8);
  expect(misses.every((bot) => bot.hp === 92 && bot.vx === 0)).toBe(true);
  expect(player.water).toBe(30 - BURST_LITERS);
});

test('right-click never soaks or shoves a host behind solid cover', () => {
  const { game, fight, player } = setup();
  const blocked = cellAt(player.x - 1, player.z);
  game.map.tiles[blocked].solid = true;
  const live = new Game(true, 67, false);
  live.skip();
  for (let n = 0; n < 300 && !live.enemies.length; n++) live.step(STEP, idle);
  const bot = { ...live.enemies[0], x: -2.5, z: player.z, hp: 92, vx: 0, vz: 0 };
  fight.enemies.push(bot);
  fight.step(0, trigger);
  advanceJet(fight);
  expect(bot.hp).toBe(92);
  expect(bot.vx).toBe(0);
});

test('the wider fan catches both flanks without widening the 43.2° projectile guard', () => {
  const live = new Game(true, 67, false);
  live.skip();
  for (let n = 0; n < 300 && !live.enemies.length; n++) live.step(STEP, idle);
  const { player, fight, bolt, game } = setup();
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
  expect(fight.threats.bolts).toHaveLength(targets.length);
  const arrival = Math.ceil(2 / (JET_SPEED * STEP));
  for (let tick = 0; tick < arrival; tick++) {
    fight.threats.sweepCounterjet(STEP, player, game.shotBlocked, game.events);
    fight.practiceHose(STEP, idle);
  }
  for (const { bot, shot, inside } of targets) {
    expect(92 - bot.hp).toBeCloseTo(13.2);
    expect(fight.threats.bolts.includes(shot)).toBe(!inside);
  }
});

test('Counterjet has a flat mouth, a tapering core, and a shove-only outer zone', () => {
  const { game, player, fight } = setup();
  fight.begin(11);
  for (let n = 0; n < 300 && !fight.enemies.length; n++) fight.step(STEP, idle);
  const template = fight.enemies[0];
  fight.clear();
  fight.step(STEP, idle); // Exclude the crowd solver's separation impulses from this shot.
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
  advanceJet(fight);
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
  expect(distance(player, event.at)).toBe(0);
  expect(distance(player, fan[Math.floor(fan.length / 2)])).toBeCloseTo(5);
  const burst = game.events.find((e) => e.kind === 'burst')!;
  expect(distance(player, burst.at)).toBe(0);
  expect(burst.strength).toBe(3);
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
  const { game, player, fight } = setup();
  for (let x = -5; x <= 0; x++) game.map.tiles[cellAt(x + 0.5, 0.5)].solid = true;
  fight.step(0, trigger);
  const event = game.events.find((e) => e.kind === 'counterjet')!;
  expect(event.fan!.every((point) => point.z <= 0.00001)).toBe(true);
  expect(event.fan!.some((point) => point.z < player.z - 3)).toBe(true);
  const fan = event.fan!;
  expect(distance(player, fan[Math.floor(fan.length / 2)])).toBeCloseTo(5);
});

test('the same paid press brakes, accelerates or redirects only a moving glide', () => {
  for (const [gliding, x, z, vx, vz] of [
    [true, 1, 0, 6, 0],
    [true, -1, 0, 14, 0],
    [true, 0, -1, 10, 4],
    [false, 1, 0, 0, 0],
  ] as const) {
    const { player: p, fight } = setup();
    p.gliding = gliding;
    p.glideVelocity.x = gliding ? 10 : 0;
    p.aim = { x: p.x + x * 4, z: p.z + z * 4 };
    fight.step(STEP, trigger);
    expect(p.glideVelocity).toEqual({ x: vx, z: vz });
    fight.step(STEP, trigger);
    expect(p.glideVelocity).toEqual({ x: vx, z: vz });
  }
});

test.each([38, 39])(
  'Dash moves first, then Pulse and only a funded Counterjet kicks at %i L',
  (water) => {
    const { game, player: p } = setup();
    game.skip();
    Object.assign(p, { water, gliding: true });
    p.glideVelocity.x = 10;
    game.step(STEP, { ...trigger, dash: true, pulse: true });
    const fired = water === 39;
    const spent = 12 + 8 + (fired ? BURST_LITERS : 0);
    expect(p.x).toBeCloseTo(0.9);
    expect(p.pulseCooldown).toBe(5);
    expect(p.water).toBe(water - spent);
    expect(game.liters).toBe(spent);
    expect(p.glideVelocity.x).toBeCloseTo(fired ? 17 : 24);
    expect(p.dashTime > 0).toBe(!fired);
    expect(p.dashCooldown).toBeGreaterThan(1.5);
    expect(p.gliding).toBe(true);
    game.step(STEP, idle);
    expect(p.x - 0.9).toBeCloseTo(fired ? 17 * STEP : 0.4, 2);
  },
);
