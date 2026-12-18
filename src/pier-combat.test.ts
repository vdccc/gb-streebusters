import { expect, test } from 'bun:test';
import { UNITS } from './content';
import { Fight } from './fight';
import { Game, STEP } from './game';
import type { EnemyKind } from './model';
import { NO_CELL } from './world';

const idle = { x: 0, z: 0, aim: { x: 9.5, z: 0.5 }, spray: false, burst: false, pulse: false };

function yard(short = false) {
  const game = new Game(short, 67, false);
  game.skip();
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  const fight = new Fight(game);
  Object.assign(game.player, { x: 0.5, z: 0.5, aim: { ...idle.aim }, nozzle: 'narrow' });
  function add(kind: EnemyKind, x = 3.5, z = 0.5, id = 1) {
    const unit: Fight['enemies'][number] = {
      x,
      z,
      kind,
      id,
      hp: UNITS[kind].hp,
      capacity: UNITS[kind].hp,
      facing: 0,
      wet: 0,
      windup: 0,
      livery: 111,
      vx: 0,
      vz: 0,
      cooldown: 0,
      waypoint: NO_CELL,
      windupDamage: 0,
      spawnClock: 5,
      offspring: 0,
      replica: false,
      escort: false,
      pursuingPlayer: false,
      target: null,
    };
    fight.enemies.push(unit);
    return unit;
  }
  return { game, fight, add };
}

test.each(['clerk', 'courier', 'sludge'] as const)(
  'focused Needle contact pops a full-size %s in about half a second',
  (kind) => {
    const { fight, add } = yard();
    const bot = add(kind);
    let contact = 0;
    for (let i = 0; i < 120 && bot.hp > 0; i++) {
      fight.step(STEP, { ...idle, spray: true });
      if (bot.hp < bot.capacity) contact += STEP;
    }
    expect(bot.hp).toBeLessThanOrEqual(0);
    expect(contact).toBeGreaterThanOrEqual(0.45);
    expect(contact).toBeLessThanOrEqual(0.6);
  },
);

test('a dry pack splits left and right, leads a glide, then loses the angle under direct fire', () => {
  function approach(id: number, glide: number, soaking: boolean) {
    const { game, fight, add } = yard();
    const bot = add('courier', 5.5, 0.5, id);
    add('clerk', -10.5, 0.5, 100);
    game.player.gliding = glide !== 0;
    game.player.glideVelocity.z = glide;
    if (soaking) bot.directHit = 0.95;
    for (let i = 0; i < 15; i++) fight.step(STEP, idle);
    return bot.z - 0.5;
  }
  const left = approach(1, 0, false);
  const right = approach(2, 0, false);
  expect(left).toBeLessThan(-0.1);
  expect(right).toBeGreaterThan(0.1);
  expect(approach(1, 13, false)).toBeGreaterThan(0);
  expect(approach(2, -13, false)).toBeLessThan(0);
  expect(Math.abs(approach(2, 0, true))).toBeLessThan(0.001);
});

test('a full-speed sweep counts each kill once at its own streak tier and throws scrap forward', () => {
  const { game, fight, add } = yard();
  game.survivors.rank.bumper = 3;
  for (let i = 0; i < 18; i++) game.streak.add();
  for (const [id, kind] of (['clerk', 'sludge', 'courier'] as const).entries()) {
    const bot = add(kind, 1.5 + id, 0.5, id + 1);
    // Stage three finishing blows to isolate streak tiers from damage tuning.
    bot.hp = 5;
  }
  const heavy = add('dozer', 4.5, 0.5, 4);
  fight.ramGlide(game.player, { x: 5.5, z: 0.5 }, 13);
  fight.step(STEP, idle);
  expect(fight.enemies).toEqual([heavy]);
  expect(heavy.hp).toBeGreaterThan(0);
  expect(game.streak.count).toBe(21);
  const wrecks = game.events.filter((e) => e.kind === 'shutdown');
  expect(wrecks.map((e) => e.streak)).toEqual([19, 20, 21]);
  expect(wrecks.every((e) => e.from && e.from.x === e.at.x - 1)).toBe(true);
  expect(game.scrap.parts.length).toBe(17);
  expect(game.scrap.parts.every((p) => p.vx > 0)).toBe(true);
  const passive = add('clerk', -2.5, 0.5, 10);
  fight.sideHit(passive, 100);
  fight.step(STEP, idle);
  expect(game.streak.count).toBe(21);
  expect(game.events.filter((e) => e.kind === 'shutdown').at(-1)?.streak).toBe(0);
});

test('Pulse stays inside the close ring, tapering damage and especially shove to zero', () => {
  const { game, fight, add } = yard();
  const start = game.player.water;
  const bots = [0.8, 1.35, 2.3, 2.65, 2.7].map((r, i) => add('dozer', 0.5 + r, 0.5, i + 1));
  fight.step(0, { ...idle, pulse: true });
  const loss = bots.map((bot) => bot.capacity - bot.hp);
  expect(loss[0]).toBeGreaterThan(20);
  expect(loss[1]).toBeCloseTo(17.1);
  expect(loss[2]).toBeGreaterThan(5);
  expect(loss[2]).toBeLessThan(10);
  expect(loss[3]).toBeGreaterThan(0);
  expect(loss[3]).toBeLessThan(1.1);
  expect(loss[4]).toBe(0);
  expect(bots[0].vx).toBeGreaterThan(0);
  expect(bots[2].vx).toBeLessThan(bots[0].vx * 0.25);
  expect(game.player.water).toBe(start - 8);
  expect(game.player.pulseCooldown).toBe(5);
});

test('ram spends speed in hull-entry order and runs out inside a dense pack', () => {
  const { game, fight, add } = yard();
  const pack = Array.from({ length: 30 }, (_, i) => add('clerk', 1.5 + i * 0.1, 0.5, i + 1));
  fight.enemies.reverse();
  const retained = fight.ramGlide(game.player, { x: 5.5, z: 0.5 }, 13);
  expect(retained * 13).toBeCloseTo(5.5);
  expect(pack[0].hp).toBeLessThanOrEqual(0);
  expect(pack[1].hp).toBeGreaterThan(0);
  for (let i = 1; i < 5; i++) expect(pack[i].hp).toBeLessThan(pack[i + 1].hp);
  expect(pack.slice(6).every((bot) => bot.hp === bot.capacity && bot.vx > 0 && !bot.wet)).toBe(true);
});

test('low-speed glides fan bots out; damage rises continuously with contact speed', () => {
  const { game, fight, add } = yard();
  const left = add('clerk', 2, 0.12, 1);
  const right = add('clerk', 2, 0.88, 2);
  const center = add('clerk', 2, 0.5, 3);
  const from = game.player;
  const to = { x: 3, z: 0.5 };
  expect(fight.ramGlide(from, to, 5)).toBe(1);
  expect(left.vz).toBeLessThan(-1);
  expect(right.vz).toBeGreaterThan(1);
  expect(center.vx).toBeGreaterThan(1);
  expect([left, right, center].every((bot) => bot.hp === bot.capacity)).toBe(true);
  const damage = (speed: number) => {
    fight.enemies.length = 0;
    const target = add('clerk', 2, 0.5);
    target.hp = target.capacity = 100;
    fight.ramGlide(from, to, speed);
    return 100 - target.hp;
  };
  expect(damage(6.5)).toBe(0);
  expect(damage(7)).toBeLessThan(0.2);
  expect(damage(8)).toBeGreaterThan(0.5);
  expect(damage(8)).toBeLessThan(1);
  expect(damage(10)).toBeGreaterThan(damage(8) * 5);
  expect(damage(13)).toBeCloseTo(26.4);
});

test.each(['dozer', 'market'] as const)('ram displaces a %s without crushing it', (kind) => {
  const { game, fight, add } = yard();
  const bot = add(kind, 2.5);
  expect(fight.ramGlide(game.player, { x: 3, z: 0.5 }, 13) * 13).toBeCloseTo(10);
  expect(bot.hp).toBeGreaterThan(bot.capacity * 0.6);
  expect(bot.stun).toBeCloseTo(0.22);
  for (let i = 0; i < 12; i++) fight.step(STEP, idle);
  expect(bot.x).toBeGreaterThan(3.2);
  expect(bot.stun).toBeGreaterThan(0);
});

test.each([0, 1, 2, 3])(
  'held Glide spends momentum and recovers at cruise rate, Momentum Plow %i',
  (rank) => {
    const { game, add } = yard();
    const glide = { ...idle, x: 1, glide: true };
    game.survivors.rank.bumper = rank;
    for (let i = 0; i < 40; i++) game.step(STEP, glide);
    expect(game.player.glideVelocity.x).toBeCloseTo(13);
    for (let i = 0; i < 2; i++) game.enemies.push(add('clerk', game.player.x + 0.6, 0.5, 100 + i));
    game.step(STEP, glide);
    const after = 13 - 2.5 * (1 - 0.15 * rank);
    expect(game.player.glideVelocity.x).toBeCloseTo(after);
    expect(game.events.filter((e) => e.kind === 'ram')).toHaveLength(2);
    game.step(STEP, glide);
    expect(game.player.glideVelocity.x).toBeCloseTo(after + 12 * STEP);
    for (let i = 0; i < 30; i++) game.step(STEP, glide);
    expect(game.player.glideVelocity.x).toBeCloseTo(13);
  },
);

test.each([false, true])('held Glide cannot safely mow down a 30-clerk wall (short: %s)', (short) => {
  const { game, add } = yard(short);
  const glide = { ...idle, x: 1, glide: true };
  game.player.x = -9.5;
  for (let i = 0; i < 40; i++) game.step(STEP, glide);
  expect(game.player.glideVelocity.x).toBeCloseTo(13);
  const pack = Array.from({ length: 30 }, (_, i) =>
    add('clerk', game.player.x + 0.9 + Math.floor(i / 3) * 0.82, 0.5 + ((i % 3) - 1) * 0.72, 101 + i),
  );
  game.enemies.push(...pack);
  let minSpeed = 13;
  for (let i = 0; i < 90; i++) {
    game.step(STEP, glide);
    minSpeed = Math.min(minSpeed, game.player.glideVelocity.x);
  }
  expect(minSpeed).toBeLessThan(6.5);
  expect(pack.filter((bot) => bot.hp <= 0).length).toBeLessThan(10);
  expect(game.player.hp).toBeLessThan(100);
});
