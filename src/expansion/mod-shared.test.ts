import { expect, test } from 'bun:test';
import { Game } from '../game';
import { cellAt } from '../grid';
import type { Enemy } from '../model';
import type { ContactEvent, Frame, Pattern } from './behavior';
import { entries } from './mod-shared';

const bases = ['narrow', 'triple', 'wide', 'rotary', 'hammer', 'conductor'] as const;
function setup(base: (typeof bases)[number], mod: keyof typeof entries) {
  const game = new Game();
  const ctx = game.combat;
  Object.assign(ctx.player, { x: 0.5, z: 0.5, nozzle: base });
  const mechanic = entries[mod].behavior.create();
  const aim = { x: 1, z: 0 };
  const frame: Frame = {
    aim,
    held: true,
    selected: true,
    paid: true,
    rank: 1,
    input: { x: 0, z: 0, spray: true, pulse: false, burst: false, aim },
  };
  function shoot() {
    const shot: Pattern = {
      angles: [0],
      damage: 10,
      push: 10,
      width: 0.2,
      reach: 10,
      spread: 0,
      propDamage: 10,
      gap: false,
      rotorPhase: 0,
      rotorRadius: 1,
      pierce: 0,
      secondaryScale: 1,
      heading: 0,
      cost: 1,
      recoil: 0,
    };
    mechanic.pattern!(ctx, frame, shot);
    return shot;
  }
  return { ctx, game, mechanic, frame, shoot };
}

for (const base of bases) {
  test(`${base}: Outrigger counts only paid stationary ticks and loses the brace to recoil or drift`, () => {
    const { ctx, game, mechanic, frame, shoot } = setup(base, 'M19');
    function step(recoil = 0) {
      mechanic.preMove!(ctx, frame);
      mechanic.postMove!(ctx, frame);
      const shot = shoot();
      ctx.player.x += recoil;
      mechanic.settle!(ctx, frame);
      game.combatTick++;
      return shot.reach;
    }
    frame.paid = false;
    mechanic.preMove!(ctx, frame);
    mechanic.settle!(ctx, frame);
    frame.paid = true;
    for (let i = 0; i < 30; i++) expect(step()).toBe(10);
    expect(step(0.01)).toBe(12.5);
    for (let i = 0; i < 30; i++) expect(step()).toBe(8);
    expect(step()).toBe(12.5);
    mechanic.preMove!(ctx, frame);
    ctx.player.z += 1 / 60;
    mechanic.postMove!(ctx, frame);
    expect(shoot().reach).toBe(8);
  });

  test(`${base}: Washdown widens only pavement, once for 60 paid ticks, from actual tap volume`, () => {
    const { ctx, game, mechanic, frame, shoot } = setup(base, 'M20');
    game.scenery.impact(ctx.player, 10, 250);
    const strip = game.map.tiles[cellAt(2.5, -0.5)];
    const wall = game.map.tiles[cellAt(3.5, -0.5)];
    const beyond = game.map.tiles[cellAt(5.5, -0.5)];
    for (const tile of game.map.tiles) tile.solid = false;
    wall.solid = true;
    strip.dirt = 0.5;
    function fire() {
      strip.wet = 0;
      const shot = shoot();
      expect(shot.damage).toBe(8);
      expect(shot.width).toBe(0.2);
      if (shot.washWidth) mechanic.wash!(ctx, ctx.player, 1, 0, 4, shot.washWidth);
      game.combatTick++;
      return strip.wet;
    }
    ctx.player.water = 10;
    ctx.player.water += 80;
    expect(fire()).toBe(0);
    mechanic.draw!(ctx, 39.9);
    expect(fire()).toBe(0);
    mechanic.draw!(ctx, 0.1);
    mechanic.draw!(ctx, 80);
    frame.selected = false;
    game.combatTick += 90;
    frame.selected = true;
    for (let i = 0; i < 60; i++) expect(fire()).toBeGreaterThan(0);
    expect(fire()).toBe(0);
    expect(strip.dirt).toBe(0.5);
    expect(wall.wet).toBe(0);
    expect(beyond.wet).toBe(0);
  });

  test(`${base}: Slipstream needs distinct paid direct hits and cannot refresh or accelerate Glide`, () => {
    const { ctx, game, mechanic, frame, shoot } = setup(base, 'M21');
    const first: Enemy = {
      kind: 'clerk',
      id: 1,
      x: 2,
      z: 0,
      hp: 10,
      capacity: 10,
      livery: 0,
      facing: 0,
      wet: 0,
      windup: 0,
    };
    const second = { ...first, id: 2 };
    function hit(target: Enemy, overrides?: Partial<ContactEvent>) {
      const shot = shoot();
      expect(shot.push).toBeCloseTo(7);
      mechanic.impact!(ctx, {
        target,
        source: base,
        from: ctx.player,
        direct: true,
        secondary: false,
        paidSlot: ctx.slot,
        modifier: 'M21',
        push: shot.push,
        damage: shot.damage,
        ...overrides,
      });
    }
    function walk(tick: number) {
      game.combatTick = tick;
      ctx.modifiers.walk = 1;
      mechanic.preMove!(ctx, frame);
      return ctx.modifiers.walk;
    }
    hit(first);
    hit(first);
    hit(second, { secondary: true });
    hit(second, { paidSlot: undefined });
    hit(second, { source: 'pulse', modifier: undefined });
    expect(walk(1)).toBe(1);
    game.combatTick = 30;
    hit(second);
    expect(walk(31)).toBe(1);
    game.combatTick = 59;
    hit(first);
    expect(walk(60)).toBe(1.15);
    hit(first);
    hit(second);
    ctx.player.glideVelocity.x = ctx.rules.player.mech.speed * 1.15;
    frame.input.glide = true;
    expect(walk(61)).toBe(1);
    expect(ctx.player.glideVelocity.x).toBeLessThanOrEqual(ctx.rules.player.mech.speed);
    frame.input.glide = false;
    expect(walk(95)).toBe(1.15);
    expect(walk(96)).toBe(1);
  });
}
