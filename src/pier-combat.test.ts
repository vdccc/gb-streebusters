import { expect, test } from 'bun:test';
import { UNITS } from './content';
import { Fight } from './fight';
import { Game, STEP } from './game';
import type { EnemyKind } from './model';
import { NO_CELL } from './world';

const idle = { x: 0, z: 0, aim: { x: 9.5, z: 0.5 }, spray: false, burst: false, pulse: false };

function yard() {
  const game = new Game(false, 67, false);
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
  for (let i = 0; i < 18; i++) game.streak.add();
  for (const [id, kind] of (['clerk', 'sludge', 'courier'] as const).entries()) {
    const bot = add(kind, 1.5 + id, 0.5, id + 1);
    // Even pressure-buffed light bodies break, unlike the dozer.
    bot.hp = bot.capacity *= 1.45;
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

test('Pulse reaches beyond the old core, tapering damage and especially shove to zero', () => {
  const { game, fight, add } = yard();
  const start = game.player.water;
  const bots = [0.8, 2.6, 4.2, 5.1, 5.2].map((r, i) => add('dozer', 0.5 + r, 0.5, i + 1));
  fight.step(0, { ...idle, pulse: true });
  const loss = bots.map((bot) => bot.capacity - bot.hp);
  expect(loss[0]).toBeGreaterThan(22);
  expect(loss[1]).toBeCloseTo(20.7);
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
