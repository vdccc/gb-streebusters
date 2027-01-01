import { applyEdits } from '../rules';
import { expect, test } from 'bun:test';
import { Game } from '../game';
import { cellAt } from '../grid';
import type { Frame } from './behavior';
import { entries } from './attack-siege';

function street(kind: keyof typeof entries) {
  const game = new Game(false, 41, false, 1, 'campaign', { trial: true });
  game.scenery.restore([]);
  const lot = { x: 0.5, z: 6.5, w: 3, d: 3, style: 0, name: 'Depot', hp: 150, capacity: 150 };
  game.map.objectives = [lot];
  game.map.taps = [];
  for (const tile of game.map.tiles) {
    tile.solid = Math.abs(tile.x - lot.x) < 1.5 && Math.abs(tile.z - lot.z) < 1.5;
  }
  const mech = game.player;
  mech.x = kind === 'A11' || kind === 'A12' ? 0.5 : -5.5;
  mech.z = 1.5;
  mech.hp = 100;
  const actor = game.spawnFixture({
    id: kind,
    kind,
    variant: 'normal',
    position: { x: 0.5, z: kind === 'A13' ? 3.5 : -2.5 },
    facing: 0,
    tick: 0,
    count: 1,
    spacing: 0,
    controller: 'ai',
  });
  const frame: Frame = {
    actor,
    input: { x: 0, z: 0, aim: mech, spray: false, burst: false, pulse: false },
    aim: { x: 0, z: 1 },
    held: false,
    selected: false,
    paid: false,
    rank: 1,
  };
  const ctx = game.combat;
  const attack = entries[kind].behavior.create();
  function through(last: number) {
    game.phase = 'combat';
    while (game.combatTick <= last) {
      attack.intent!(ctx, frame);
      game.combatTick++;
    }
  }
  return { game, mech, actor, ctx, lot, through };
}

test('Bellows locks before flight, bursts only on the rim, and never hits the property', () => {
  for (const [z, hp] of [
    [0.5, 100],
    [1.75, 86],
    [2.5, 100],
  ]) {
    const { through, mech, lot } = street('A11');
    through(47);
    mech.z = z;
    through(65);
    expect(mech.hp).toBe(100);
    through(66);
    expect(mech.hp).toBe(hp);
    if (hp < 100) expect(mech.glideVelocity.z).toBeGreaterThan(0);
    mech.hurt = 0;
    through(90);
    expect(mech.hp).toBe(hp);
    expect(lot.hp).toBe(150);
  }
});

test('a solid appearing after launch absorbs the capsule', () => {
  const { through, mech, game } = street('A11');
  through(49);
  mech.z = 1.75;
  game.map.tiles[cellAt(0.5, -0.5)].solid = true;
  through(66);
  expect(mech.hp).toBe(100);
});

test('Hot Cart burns on entry only; water clears the next crossing', () => {
  const { through, mech, ctx, lot } = street('A12');
  through(59);
  expect(mech.hp).toBe(100);
  through(60);
  expect(mech.hp).toBe(86);
  mech.hurt = 0;
  through(100);
  expect(mech.hp).toBe(86);
  mech.x = 3;
  through(101);
  mech.x = 0.5;
  through(102);
  expect(mech.hp).toBe(72);
  mech.hurt = 0;
  mech.x = 3;
  ctx.hit(ctx.devices[0], 6, 'W01');
  through(103);
  mech.x = 0.5;
  through(145);
  expect(mech.hp).toBe(72);
  expect(lot.hp).toBe(150);
});

test('the last tap is protected and an expired pool cannot burn', () => {
  const { game, ctx, mech, through } = street('A12');
  game.map.taps.push({ x: mech.x, z: mech.z, active: true });
  through(61);
  expect(game.intents).toHaveLength(0);
  expect(ctx.devices).toHaveLength(0);
  game.map.taps[0].active = false;
  through(62);
  mech.x = 4;
  through(211);
  expect(ctx.devices[0].hp).toBeGreaterThan(0);
  mech.x = 0.5;
  through(212);
  expect(mech.hp).toBe(100);
});

test('each surviving jaw bites once at 120 ticks; killing the clamp cancels both', () => {
  for (const intact of [0, 1, 2]) {
    const { through, lot, ctx, mech } = street('A13');
    through(119);
    expect(lot.hp).toBe(150);
    expect(ctx.devices).toHaveLength(2);
    for (let i = intact; i < 2; i++) ctx.hit(ctx.devices[i], 12, 'W01');
    through(121);
    expect(lot.hp).toBe(150 - 9 * intact);
    expect(mech.hp).toBe(100);
  }
  const { actor, lot, through, ctx } = street('A13');
  through(100);
  actor.hp = 0;
  through(120);
  expect(lot.hp).toBe(150);
  expect(ctx.devices.every((d) => d.hp <= 0)).toBe(true);
});

test('Mail Mortar reaches a nearer landing sooner and checks the landing site again', () => {
  for (const blocked of [true, false]) {
    const { game, actor, through, ctx } = street('A14');
    actor.z = 1;
    through(17);
    expect(ctx.devices).toHaveLength(0);
    if (blocked) game.map.tiles[cellAt(0.5, 4.5)].solid = true;
    through(18);
    expect(ctx.devices).toHaveLength(blocked ? 0 : 1);
  }
});

test('Mail Mortar clears a wall, but the fuse follows the pushed parcel, not the façade', () => {
  for (const divert of [false, true]) {
    const { through, game, ctx, lot, mech } = street('A14');
    game.map.tiles[cellAt(0.5, 0.5)].solid = true;
    through(35);
    expect(ctx.devices).toHaveLength(0);
    through(36);
    const parcel = ctx.devices[0];
    expect(parcel.z).toBe(4.5);
    through(125);
    expect(lot.hp).toBe(150);
    if (divert) {
      ctx.hit(parcel, 20, 'W01', 2, { x: 0.5, z: 4.9 });
      expect(parcel.z).toBeCloseTo(2.5);
    }
    mech.x = 0.5;
    mech.z = 2.5;
    through(127);
    expect(lot.hp).toBe(divert ? 150 : 132);
    expect(mech.hp).toBe(divert ? 82 : 100);
  }
});

test('Dolly releases after one second; spray destroys the wheel without a blast', () => {
  for (const spray of [false, true]) {
    const { through, ctx, mech, lot } = street('A15');
    through(59);
    expect(ctx.devices).toHaveLength(0);
    through(70);
    const wheel = ctx.devices[0];
    expect(wheel.z).toBeCloseTo(-1.5);
    if (spray) ctx.hit(wheel, 6, 'W01');
    mech.x = 0.5;
    mech.z = 4.5;
    through(140);
    expect(lot.hp).toBe(spray ? 150 : 132);
    expect(mech.hp).toBe(spray ? 100 : 82);
    if (!spray) expect(mech.glideVelocity.z).toBeLessThan(0);
  }
});

test('the first planter takes the wheel hit in place of the property', () => {
  const { through, game, lot } = street('A15');
  game.points = 100;
  game.build = 'planter';
  expect(game.place({ x: 0.5, z: 1.5 })).toBe(true);
  const planter = game.deployables[0];
  const before = planter.hp;
  through(140);
  expect(planter.hp).toBe(Math.max(0, before - 18));
  expect(lot.hp).toBe(150);
});

test('a released wheel runs its latched three-second timer even after the launcher dies', () => {
  const { through, game, mech, actor, lot } = street('A15');
  game.setRules(applyEdits(game.rules, [{ kind: 'number', key: 'mechanic.A15.speed', value: 1 }]));
  through(61);
  actor.hp = 0;
  game.setRules(applyEdits(game.rules, [{ kind: 'number', key: 'mechanic.A15.speed', value: 12 }]));
  mech.x = 0.5;
  mech.z = 0.5;
  through(239);
  expect(mech.hp).toBe(100);
  through(240);
  expect(mech.hp).toBe(82);
  expect(lot.hp).toBe(150);
});

test('the property lock rejects a second siege until both jaws are broken', () => {
  const { game, ctx, through } = street('A13');
  through(0);
  const claim = { actorId: 90, kind: 'A14' as const, strike: 90, end: 91, strips: [], propertyIndex: 0 };
  expect(ctx.reserve(claim)).toBe(false);
  for (const jaw of game.combat.devices) ctx.hit(jaw, 12, 'W01');
  through(1);
  expect(ctx.reserve(claim)).toBe(true);
});
