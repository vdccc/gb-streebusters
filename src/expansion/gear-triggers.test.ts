import { expect, test } from 'bun:test';
import { idle } from '../../scripts/qa-drive';
import { Game, STEP } from '../game';
import { cellAt } from '../grid';
import type { Enemy } from '../model';
import type { ContactEvent, Frame } from './behavior';
import { entries } from './gear-triggers';

function street() {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  const at = game.map.tiles.find(({ x, z }) => {
    if (Math.abs(x) > 10 || Math.abs(z) > 10) return false;
    for (let i = -3; i <= 3; i++) if (game.blocked(cellAt(x + i, z))) return false;
    return true;
  })!;
  const { x, z } = at;
  Object.assign(game.player, { x, z });
  const clerk = (offset: number, controller: 'passive' | 'ai' = 'passive') =>
    game.spawnFixture({
      id: `clerk-${offset}`,
      kind: 'clerk',
      variant: 'normal',
      position: { x: x + offset, z },
      facing: 0,
      tick: 0,
      count: 1,
      spacing: 0,
      controller,
    });
  return { game, ctx: game.combat, clerk, x, z };
}

test.each([-1, 1])(
  'G01 reverses the live Pulse shove on side %i without changing cost or damage',
  (side) => {
    function pulse(equipped: boolean) {
      const { game, clerk, x } = street();
      if (equipped) game.survivors.gear.G01 = 1;
      game.phase = 'combat';
      const unit = clerk(2 * side, 'ai');
      const water = game.player.water;
      game.step(STEP, { ...idle, pulse: true });
      expect(water - game.player.water).toBeCloseTo(8);
      expect(game.player.pulseCooldown).toBeCloseTo(5);
      return { displacement: (unit.x - x) * side - 2, hp: unit.hp };
    }
    const stock = pulse(false);
    const equipped = pulse(true);
    expect(stock.displacement).toBeGreaterThan(0);
    expect(equipped.displacement).toBeLessThan(0);
    expect(equipped.hp).toBe(stock.hp);
  },
);

test.each([-1, 1])('G01 tows toward the mech on side %i without a second shove or Echo', (side) => {
  const { game, ctx, clerk, x } = street();
  const near = clerk(side * 2);
  const tied = clerk(-side * 2);
  const wreck = clerk(side);
  wreck.hp = 0;
  const hp = near.hp;
  const pushed: Enemy[] = [];
  entries.G01.behavior.create().afterPulse!(ctx, [wreck, tied, near], (unit) => pushed.push(unit));
  expect(pushed).toEqual([tied]);
  expect((near.x - x) * side).toBeCloseTo(game.rules.enemy.clerk.radius + 0.25);
  expect(near.hp).toBe(hp);
  expect(near.stun ?? 0).toBe(0);
  expect(game.echoFronts).toHaveLength(0);
  expect(game.effects[0].target).toBe(near.id);
});

test('G01 skips an occluded Clerk and leaves heavy and outward impulses alone', () => {
  const { game, ctx, x, z, clerk } = street();
  const hidden = clerk(2);
  const heavy: Enemy = { ...hidden, id: 100, kind: 'dozer', x: x - 1 };
  const far = clerk(-2.5);
  game.map.tiles[cellAt(x + 1, z)].solid = true;
  const pushed: Enemy[] = [];
  entries.G01.behavior.create().afterPulse!(ctx, [hidden, heavy, far], (unit) => pushed.push(unit));
  expect(pushed).toEqual([hidden, heavy]);
  expect(hidden.x).toBe(x + 2);
  expect(far.x).toBeCloseTo(x - 1);
});

function handoff() {
  const { game, ctx, clerk } = street();
  const gear = entries.G02.behavior.create();
  const bot = clerk(2);
  const other = clerk(-2);
  function hit(tick: number, paidSlot?: 0 | 1, target: Enemy = bot, secondary = false) {
    game.combatTick = tick;
    const event: ContactEvent = {
      target,
      damage: 1,
      push: 0,
      secondary,
      direct: true,
      paidSlot,
      source: paidSlot ? 'trident' : 'needle',
      from: game.player,
    };
    gear.impact!(ctx, event);
    return event.damage;
  }
  return { hit, bot, other };
}

test('G02 requires paid direct hits from distinct slots on one bot, even across intervening hits', () => {
  const { hit, bot, other } = handoff();
  expect(hit(0, 0)).toBe(1);
  expect(hit(1, 0)).toBe(1);
  expect(hit(2, 1, other)).toBe(1);
  expect(hit(3)).toBe(1);
  expect(hit(4, 1, bot, true)).toBe(1);
  expect(hit(91, 1)).toBe(7);
  expect(hit(92, 0, other)).toBe(1);
  expect(hit(330, 1)).toBe(1);
  expect(hit(331, 0)).toBe(7);
});

test('G02 swapping or hitting after the window cannot cash a handoff', () => {
  const { hit } = handoff();
  hit(0, 0);
  expect(hit(91, 1)).toBe(1);
  expect(hit(92, 1)).toBe(1);
});

function tray() {
  const { game, ctx, x, z } = street();
  const gear = entries.G03.behavior.create();
  game.player.water = 40;
  const bolt = { x: x + 2, z, dx: -1, dz: 0, mass: 0.1, speed: 9 };
  gear.ability!(ctx, 'pulse');
  game.combatTick = 150;
  gear.ability!(ctx, 'counterjet');
  game.combatTick = 300;
  gear.ability!(ctx, 'pulse');
  expect(gear.intercept!(ctx, bolt)).toBe(false);
  expect(game.player.water).toBe(40);
  game.combatTick = 450;
  gear.ability!(ctx, 'counterjet');
  return { game, ctx, gear, bolt };
}

test('a fast bolt crosses a tray between ticks, but not through a clipped segment', () => {
  const { ctx, gear, bolt } = tray();
  const fast = { ...bolt, x: bolt.x + 2, speed: 480 };
  expect(gear.intercept!(ctx, { ...fast, travel: 0.5 })).toBe(false);
  expect(gear.intercept!(ctx, { ...fast, travel: 8 })).toBe(true);
});

test('G03 leaves a stationary tray: first hostile bolt only, including the last active tick', () => {
  const { game, ctx, gear, bolt } = tray();
  game.player.x += 5;
  game.combatTick += 119;
  expect(gear.intercept!(ctx, { ...bolt, returned: true })).toBe(false);
  expect(gear.intercept!(ctx, { ...bolt, x: game.player.x })).toBe(false);
  expect(gear.intercept!(ctx, bolt)).toBe(true);
  expect(gear.intercept!(ctx, bolt)).toBe(false);
  expect(game.player.water).toBe(46);
});

test('G03 expires at two seconds and cannot bank overflow for the next shot', () => {
  const expired = tray();
  expired.game.combatTick += 120;
  expect(expired.gear.intercept!(expired.ctx, expired.bolt)).toBe(false);
  const { game, ctx, gear, bolt } = tray();
  game.player.water = game.player.tank;
  expect(gear.intercept!(ctx, bolt)).toBe(true);
  expect(game.player.water).toBe(game.player.tank);
  game.player.water -= 10;
  expect(gear.intercept!(ctx, bolt)).toBe(false);
  expect(game.player.water).toBe(game.player.tank - 10);
});

function route() {
  const { game, ctx } = street();
  const gear = entries.G04.behavior.create();
  const frame: Frame = {
    input: idle,
    aim: { x: 1, z: 0 },
    held: false,
    paid: false,
    rank: 1,
    selected: true,
  };
  function pickup(tick: number, origin: number, x = 0) {
    game.combatTick = tick;
    gear.pickup!(ctx, {
      id: tick,
      kind: 'xp',
      value: 1,
      pulling: true,
      x,
      z: 0,
      origin: { x: origin, z: 0 },
    });
  }
  function walk(tick: number) {
    game.combatTick = tick;
    ctx.modifiers.walk = 1;
    gear.preMove!(ctx, frame);
    return ctx.modifiers.walk;
  }
  return { pickup, walk };
}

test('G04 uses original coordinates, pays at six seconds, then resets the route', () => {
  const { pickup, walk } = route();
  pickup(0, 0);
  pickup(180, 3);
  pickup(360, 6);
  expect(walk(361)).toBe(1.25);
  for (let tick = 362; tick <= 480; tick++) {
    expect(walk(tick)).toBe(1.25);
    if (tick === 362) pickup(tick, 9);
    if (tick === 363) pickup(tick, 12);
  }
  expect(walk(481)).toBe(1);
});

test('G04 attraction cannot earn distance; a late third pickup can start a newer route', () => {
  const { pickup, walk } = route();
  pickup(0, 0, 0);
  pickup(1, 1, 3);
  pickup(2, 2, 6);
  expect(walk(3)).toBe(1);
  pickup(180, 5);
  pickup(363, 8);
  expect(walk(364)).toBe(1);
  pickup(365, 11);
  expect(walk(366)).toBe(1.25);
});
