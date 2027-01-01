import { expect, test } from 'bun:test';
import { Game } from '../game';
import type { Enemy } from '../model';
import type { ContactEvent, Frame, Pattern } from './behavior';
import { entries } from './mod-beats';

function yard(id: keyof typeof entries) {
  const game = new Game();
  for (const tile of game.map.tiles) tile.solid = false;
  game.scenery.impact({ x: 0, z: 0 }, 64, 250);
  const source = id < 'M16' ? 'hammer' : 'conductor';
  Object.assign(game.player, { x: 0, z: 0, nozzle: source, mutator: id });
  const ctx = game.combat;
  const mod = entries[id].behavior.create();
  const frame: Frame = {
    aim: { x: 1, z: 0 },
    held: true,
    selected: true,
    paid: true,
    rank: 1,
    input: { x: 0, z: 0, aim: { x: 10, z: 0 }, spray: true, pulse: false, burst: false },
  };
  function shoot(tick: number, heading = 0) {
    game.combatTick = tick;
    const shot: Pattern = {
      angles: [0],
      damage: 20,
      push: 4,
      reach: 10,
      width: 0.4,
      spread: 0,
      propDamage: 10,
      gap: false,
      rotorPhase: 0,
      rotorRadius: 0,
      pierce: 0,
      secondaryScale: 1,
      heading,
      cost: 4,
      recoil: 1.5,
    };
    mod.preMove?.(ctx, frame);
    mod.pattern?.(ctx, frame, shot);
    if (!shot.gap) ctx.spend(shot.cost, id);
    return shot;
  }
  function bot(x: number, z: number, wet = 1) {
    const unit: Game['enemies'][number] = {
      x,
      z,
      kind: 'clerk',
      id: game.enemies.length + 1,
      hp: 100,
      capacity: 100,
      wet,
      vx: 0,
      vz: 0,
      livery: 1,
      facing: 0,
      windup: 0,
      cooldown: 0,
      waypoint: -1,
      windupDamage: 0,
      spawnClock: 1,
      offspring: 0,
      replica: false,
      escort: true,
      pursuingPlayer: false,
      target: null,
    };
    game.enemies.push(unit);
    return unit;
  }
  function contact(target: Enemy, secondary = false) {
    const event: ContactEvent = {
      target,
      from: game.player,
      direct: !secondary,
      secondary,
      source,
      damage: 20,
      push: 4,
      modifier: id,
      heading: 0,
      paidSlot: 0,
    };
    mod.impact!(ctx, event);
    return event;
  }
  return { game, frame, bot, shoot, contact };
}

function screen(game: Game) {
  const bounds = { minX: 3.4, maxX: 3.6, minZ: -1, maxZ: 1 };
  game.covers.push({ id: 1, kind: 'screen', current: bounds, previous: bounds });
}

test('Double Knock locks direction across a lateral step and release but pays and recoils only on 0 and 36', () => {
  const { game, frame, shoot } = yard('M13');
  const before = game.player.water;
  screen(game);
  expect(shoot(0)).toMatchObject({ damage: 12, recoil: 1.5, cost: 4 });
  expect(game.combat.visible(game.player, { x: 6, z: 0 })).toBe(false);
  expect(shoot(11)).toMatchObject({ gap: true, cost: 0, recoil: 0 });
  game.player.z = 2;
  frame.held = false;
  const echo = shoot(12, Math.PI / 2);
  expect(echo).toMatchObject({ gap: false, damage: 12, heading: 0, recoil: 0, cost: 0 });
  expect(game.combat.visible(game.player, { x: 6, z: 2 })).toBe(true);
  frame.held = true;
  expect(shoot(35).gap).toBe(true);
  expect(shoot(36).gap).toBe(false);
  expect(game.player.water).toBe(before - 8);
});

test('swapping cancels the second slug, not the cycle or payment', () => {
  const { game, frame, shoot } = yard('M13');
  const before = game.player.water;
  shoot(0);
  frame.selected = false;
  shoot(1);
  frame.selected = true;
  expect(shoot(12).gap).toBe(true);
  expect(shoot(35).gap).toBe(true);
  expect(game.player.water).toBe(before - 4);
  game.player.water = 1;
  expect(shoot(36).gap).toBe(true);
  expect(shoot(48).gap).toBe(true);
});

test('Bell Mouth clips splash, caps it at two and ignores secondary and terrain contacts', () => {
  const { game, shoot, bot, contact } = yard('M14');
  screen(game);
  const starter = bot(3, 0);
  const blocked = bot(4, 0);
  const a = bot(3, 1);
  const b = bot(3, -1.2);
  const beyond = bot(1.5, 0);
  shoot(0);
  contact(starter, true);
  expect(a.hp).toBe(100);
  expect(contact(starter).damage).toBe(13);
  contact(a, true);
  expect([starter.hp, blocked.hp, a.hp, b.hp, beyond.hp]).toEqual([100, 100, 94, 94, 100]);
  expect(shoot(28).gap).toBe(true);
  shoot(29);
  shoot(30);
  expect(a.hp).toBe(94);
});

test('Kerb Jack replaces forward push with a single lateral shove; ties go left and heavies stay put', () => {
  const { game, shoot, bot, contact } = yard('M15');
  const light = bot(3, 0);
  const heavy = bot(4, 0);
  heavy.kind = 'dozer';
  shoot(0);
  const hit = contact(light);
  game.combat.hit(light, hit.damage, 'M15', hit.push, hit.from, true);
  expect([light.hp, light.vx, light.vz]).toEqual([90, 0, -4]);
  expect(contact(heavy, true).from).toBe(game.player);
  shoot(29);
  expect(contact(heavy).push).toBe(0);
  light.z = 0.2;
  shoot(58);
  expect(contact(light).from.z).toBeLessThan(light.z);
});

test('Busbar needs a wet starter, forks by distance then stable ID and spends once per 24 ticks', () => {
  const { game, shoot, bot, contact } = yard('M16');
  game.survivors.capacitorCharge = 2;
  const starter = bot(3, 0, 0);
  const a = bot(2, 0);
  const b = bot(3, 1);
  const c = bot(3, -1);
  const d = bot(4, 0);
  const far = bot(6.5, 0);
  game.enemies.reverse();
  shoot(0);
  contact(starter);
  expect(game.survivors.capacitorCharge).toBe(2);
  starter.wet = 1;
  shoot(1);
  contact(starter);
  expect([a.hp, b.hp, c.hp, d.hp, far.hp]).toEqual([92, 92, 92, 100, 100]);
  shoot(24);
  contact(starter);
  expect(game.survivors.capacitorCharge).toBe(1);
  shoot(25);
  contact(starter);
  expect(a.hp).toBe(84);
  expect(game.survivors.capacitorCharge).toBe(0);
});

test('Long Lead skips blocked, dry and out-of-range hulls and never continues past its farthest visible target', () => {
  const { game, shoot, bot, contact } = yard('M17');
  screen(game);
  const starter = bot(3, 0);
  const near = bot(2, 0);
  const dry = bot(3, 4.5, 0);
  const blocked = bot(7.5, 0);
  const distant = bot(3, -4.6);
  const hit = bot(-1, 0);
  shoot(0);
  contact(starter);
  expect([near.hp, dry.hp, blocked.hp, distant.hp, hit.hp]).toEqual([100, 100, 100, 100, 88]);
});

test('Circuit Breaker ignores returned and hidden bolts; only a successful erase costs charge and starts recharge', () => {
  const { game, shoot, bot, contact } = yard('M18');
  screen(game);
  const starter = bot(3, 0);
  const neighbor = bot(3, 1);
  game.survivors.capacitorCharge = 1;
  shoot(0);
  contact(starter);
  expect(game.survivors.capacitorCharge).toBe(1);
  const hostile: Game['threats'][number] = {
    x: 1,
    z: 0,
    dx: 1,
    dz: 0,
    speed: 5,
    mass: 0.1,
    remaining: 3,
    damage: 5,
    pass: 'new',
  };
  const hidden = { ...hostile, x: 4 };
  const returned = { ...hostile, x: 2, returned: true };
  game.threats.push(hidden, returned, hostile);
  shoot(1);
  contact(starter);
  expect(game.threats).toHaveLength(2);
  expect(game.threats).toContain(hidden);
  expect(game.threats).toContain(returned);
  expect(game.survivors.capacitorCharge).toBe(0);
  game.covers.length = 0;
  shoot(24);
  contact(starter);
  expect(game.threats).toContain(hidden);
  shoot(25);
  contact(starter);
  expect(game.threats).toEqual([returned]);
  expect(game.survivors.capacitorCharge).toBe(0);
  expect(neighbor.hp).toBe(100);
});
